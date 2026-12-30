import { findMachines } from '@module/dnd5e/find-machines';
import type { Surroundings } from '@module/engine/run';
import { advance, assign, startRun, waitsOf } from '@module/engine/run';
import { log } from '@module/lib/logger';
import type { DomainEvent, MachineDefinition, Wait } from '@module/model/definition';
import { concentration2024 } from '@module/model/definitions/hold-person-2024';
import type { Observation, Run } from '@module/model/runtime';
import type { RecordStore } from './ports';
import type { RecordedRun } from './record';
import { NO_TURN, OUTSIDE } from './record';

/** The charts of what an actor used last. */
interface Watched extends RecordedRun {
  definitions: readonly MachineDefinition[];
}

/**
 * Tell whether an actor has a condition.
 * @param actor - The UUID of the actor
 * @param status - The condition
 * @returns Whether it has, or `undefined` if the actor cannot be found
 */
const hasStatus = (actor: string, status: string): boolean | undefined =>
  (fromUuidSync(actor) as { statuses?: ReadonlySet<string> } | null)?.statuses?.has(status);

/**
 * Find the record that what an actor does belongs in.
 * @param actor - The UUID of the actor
 * @param combat - The ID of the current combat, if it has started
 * @returns The combat if the actor takes part in it, or else the place for what is done outside combat
 */
function placeOf(actor: string, combat: string | undefined): string {
  const { id, combatants } = game.combat ?? {};
  const takesPart = combat !== undefined && id === combat && combatants?.some(({ actor: own }) => own?.uuid === actor);
  return takesPart ? combat : OUTSIDE;
}

/**
 * Tell whether an event is about a machine, where the actor alone does not say so. An actor can be under several effects,
 * and roll for several things.
 * @param watched - The charts that the machine is one of
 * @param definition - The machine
 * @param observation - The event
 * @returns Whether it is
 */
function concerns(watched: Watched, definition: MachineDefinition, observation: Observation): boolean {
  const { event, card, data } = observation;
  const { item } = watched.activity;
  const sources = (data['sources'] ?? []) as string[];

  if (definition.id === concentration2024.id) {
    // It starts before the card is made, or after it. Either way, a spell does not end the Concentration on itself.
    if (event === 'concentration.start') return !sources.includes(item);
    if (event === 'effect.removed' || event === 'duration.expired') {
      return ((data['statuses'] ?? []) as string[]).includes('concentrating') && sources.includes(item);
    }
    return event !== 'roll.save' || data['kind'] === 'concentration';
  }
  if (definition.kind === 'effect') {
    return !['effect.removed', 'duration.expired'].includes(event) || sources.includes(definition.id);
  }
  if (event === 'effect.applied') {
    return watched.definitions.some(({ id, kind }) => kind === 'effect' && sources.includes(id));
  }
  if (event === 'area.placed') return data['item'] === item;
  return card === undefined || card === watched.card;
}

/**
 * Go on from a step that nobody has to take any more.
 * @param step - What is waited for in it
 * @param event - What leads out of it
 * @param run - The run
 * @param watched - The charts
 * @param surroundings - What the engine works with
 * @returns The run after it. The same object, if it is not in that step
 */
function passStep(step: Wait['for'], event: DomainEvent, run: Run, watched: Watched, surroundings: Surroundings): Run {
  if (!waitsOf(run, watched.definitions).some(wait => wait.for === step)) return run;
  const { actor, card } = watched;
  const passed: Observation = {
    event,
    subject: actor,
    targets: [],
    card,
    certainty: 'inferred',
    provenance: { origin: 'dnd5e', ref: card },
    data: {},
  };
  return advance(run, passed, surroundings);
}

/**
 * Go on from choosing targets, if there are any.
 * @param run - The run
 * @param watched - The charts
 * @param surroundings - What the engine works with
 * @returns The run
 */
const passTargeting = (run: Run, watched: Watched, surroundings: Surroundings): Run =>
  (run.instances[0]?.participants['target'] ?? []).length > 0
    ? passStep('targets', 'targets.chosen', run, watched, surroundings)
    : run;

/**
 * Runs the charts of what is used, in combat and outside it, on the one client that keeps the record. It follows what happens, and changes
 * nothing about it.
 */
export class Watcher {
  readonly #store: RecordStore;
  readonly #report: (place: string, run: RecordedRun) => void;
  /** By the place of their record, and then by the UUID of the actor. */
  readonly #watched = new Map<string, Map<string, Watched>>();
  /** Making charts can take a while, and what happens meanwhile has to wait its turn. */
  #work: Promise<void> = Promise.resolve();

  /**
   * Create a watcher.
   * @param store - Holds the runs, for going on after a reload
   * @param report - Told of every change to a run
   */
  constructor(store: RecordStore, report: (place: string, run: RecordedRun) => void) {
    this.#store = store;
    this.#report = report;
  }

  /**
   * Take in something that happened.
   * @param observation - What happened
   */
  hear(observation: Observation): void {
    if (!game.user?.isActiveGM) {
      // Somebody else goes on with them, and may hand them back later.
      this.#watched.clear();
      return;
    }
    this.#work = this.#work
      .then(() => this.#follow(observation))
      .catch((error: unknown) => {
        log.error('A chart could not follow what happened.', error);
      });
  }

  async #follow(observation: Observation): Promise<void> {
    const { event, subject, card, hidden, moment } = observation;
    const places = [OUTSIDE, ...(moment ? [moment.combat] : [])];
    for (const place of this.#watched.keys()) if (!places.includes(place)) this.#watched.delete(place);
    for (const place of places) if (!this.#watched.has(place)) this.#watched.set(place, await this.#restore(place));

    const own = placeOf(subject, moment?.combat);
    const before = this.#watched.get(own)?.get(subject);
    // An attack can be rolled without a card, or several times from one.
    const isNew =
      event === 'activity.use' ||
      (event === 'roll.attack' &&
        (before?.card !== card ||
          before?.run.instances.some(({ trace }) => trace.some(entry => entry.event === 'roll.attack'))));
    if (isNew && !hidden) await this.#begin(own, observation);

    // Everybody can read the record, so of a hidden roll it tells only that it was made.
    const told = hidden ? { ...observation, data: { kind: observation.data['kind'] } } : observation;
    const all = [...this.#watched].flatMap(([place, charts]) =>
      [...charts.values()].map(chart => [place, chart] as const),
    );
    for (const [place, watched] of all) {
      const surroundings: Surroundings = {
        definitions: watched.definitions,
        hasStatus,
        concerns: (happened, _instance, definition) => concerns(watched, definition, happened),
      };
      const isOurs = event !== 'activity.use' && card === watched.card;
      let run = isOurs ? this.#target(watched, observation, surroundings) : watched.run;
      run = advance(run, told, surroundings);
      // Whoever was targeted before the area was placed, or was not, still is.
      if (event === 'area.placed' || event === 'area.skipped') run = passTargeting(run, watched, surroundings);
      const isChanged = run !== watched.run || (isNew && place === own && watched.actor === subject);
      if (isChanged) this.#keep(place, { ...watched, run });
    }
  }

  /**
   * Take in what an event tells of the targets, before the charts follow it.
   * @param watched - The charts, which the event is about
   * @param observation - The event
   * @param surroundings - What the engine works with
   * @returns The run
   */
  #target(watched: Watched, observation: Observation, surroundings: Surroundings): Run {
    const { event, subject, targets } = observation;
    const [source] = watched.definitions;
    const each = `${source?.id ?? ''}.target`;
    let { run } = watched;
    const known = run.instances[0]?.participants['target'] ?? [];

    if (event === 'targets.chosen') {
      // Without an area the card says whom it is about. With one they can be changed, until anything is rolled.
      const isOpen = source?.nodes.some(({ id }) => id === 'targeting') === true;
      const isRolled = run.instances.some(({ trace }) => trace.some(entry => entry.event?.startsWith('roll.')));
      return isOpen && !isRolled ? assign(run, each, 'target', targets, surroundings) : run;
    }
    if (event !== 'roll.attack' && event !== 'roll.save') return run;

    // Whatever was still open before a roll is settled by it.
    run = passStep('placement', 'area.skipped', run, watched, surroundings);
    if (event === 'roll.attack' && known.length === 0 && targets.length > 0) {
      run = assign(run, each, 'target', targets, surroundings);
    }
    run = passStep('targets', 'targets.chosen', run, watched, surroundings);
    if (event === 'roll.save' && !known.includes(subject)) {
      run = assign(run, each, 'target', [...known, subject], surroundings);
    }
    return run;
  }

  async #begin(place: string, { subject, targets, card, data, moment }: Observation): Promise<void> {
    const { item, activity: id } = data;
    if (card === undefined || typeof item !== 'string' || typeof id !== 'string') return;
    const activity = { item, id };
    const definitions = await findMachines(activity);
    const [first] = definitions;
    if (!first) return;
    const run = startRun(first.id, { source: [subject], target: targets }, { definitions, hasStatus });
    const round = place === OUTSIDE || !moment ? NO_TURN.round : moment.round;
    this.#watched.get(place)?.set(subject, { actor: subject, card, round, activity, definitions, run });
  }

  #keep(place: string, watched: Watched): void {
    this.#watched.get(place)?.set(watched.actor, watched);
    const { actor, card, round, activity, run } = watched;
    this.#report(place, { actor, card, round, activity, run });
  }

  async #restore(place: string): Promise<Map<string, Watched>> {
    const watched = new Map<string, Watched>();
    for (const recorded of this.#store.read(place)?.runs ?? []) {
      const definitions = await findMachines(recorded.activity);
      if (definitions.length > 0) watched.set(recorded.actor, { ...recorded, definitions });
    }
    return watched;
  }
}
