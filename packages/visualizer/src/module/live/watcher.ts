import { currentSystem, machinesOf, progressOf } from '@module/api/systems';
import type { FollowedUse } from '@module/api/uses';
import type { Surroundings } from '@module/engine/run';
import { advance, assign, lastingOf, startRun, waitsOf } from '@module/engine/run';
import { log } from '@module/lib/logger';
import type { Wait } from '@module/model/definition';
import type { GeneralEvent } from '@module/model/definitions/general-events';
import type { Observation, Run } from '@module/model/runtime';
import type { Castings, RecordStore } from './ports';
import type { RecordedRun } from './record';
import { keepRun, NO_TURN, OUTSIDE } from './record';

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
 * Tell whether what an actor is only ever in one of, and belongs to charts, goes on, such as Concentration.
 * @param watched - The charts
 * @param watched.run - Their run
 * @param watched.definitions - Their definitions
 * @returns Whether it does
 */
const sustains = ({ run, definitions }: Pick<FollowedUse, 'run' | 'definitions'>): boolean =>
  lastingOf(
    {
      instances: run.instances.filter(({ definition }) =>
        definitions.some(({ id, single }) => single && id === definition),
      ),
    },
    definitions,
  ) === 'ongoing';

/**
 * Go on from a step that nobody has to take any more.
 * @param step - What is waited for in it
 * @param event - What leads out of it
 * @param run - The run
 * @param watched - The charts
 * @param surroundings - What the engine works with
 * @returns The run after it. The same object, if it is not in that step
 */
function passStep(
  step: Wait['for'],
  event: GeneralEvent,
  run: Run,
  watched: FollowedUse,
  surroundings: Surroundings,
): Run {
  if (!waitsOf(run, watched.definitions).some(wait => wait.for === step)) return run;
  const { actor, card } = watched;
  const passed: Observation = {
    event,
    subject: actor,
    targets: [],
    card,
    certainty: 'inferred',
    provenance: { origin: game.system.id, ref: card },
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
const passTargeting = (run: Run, watched: FollowedUse, surroundings: Surroundings): Run =>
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
  readonly #castings: Castings | undefined;
  /** By the place of their record, as they are kept there. */
  readonly #watched = new Map<string, FollowedUse[]>();
  /** Making charts can take a while, and what happens meanwhile has to wait its turn. */
  #work: Promise<void> = Promise.resolve();

  /**
   * Create a watcher.
   * @param store - Holds the runs, for going on after a reload
   * @param report - Told of every change to a run
   * @param castings - Acts on what is made to wait for its last turn
   */
  constructor(store: RecordStore, report: (place: string, run: RecordedRun) => void, castings?: Castings) {
    this.#store = store;
    this.#report = report;
    this.#castings = castings;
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

  /**
   * Go on outside combat with what lasts beyond a combat, whose record is gone with it.
   * @param combat - The ID of the combat
   * @param runs - What was recorded of it
   */
  leave(combat: string, runs: readonly RecordedRun[]): void {
    if (!game.user?.isActiveGM) return;
    this.#work = this.#work
      .then(async () => {
        const watched = this.#watched.get(combat) ?? (await this.#restore(runs));
        this.#watched.delete(combat);
        await this.#open(OUTSIDE);
        for (const run of watched) {
          // Outside combat nothing takes turns, so it need not wait any longer. As it is used, it begins anew there.
          if (run.casting !== undefined && progressOf(run.run)?.underway) {
            this.#castings?.complete(run.actor, run.casting);
            continue;
          }
          // Nothing counts the turns of a long action any more, so that is left behind.
          const definitions = await machinesOf(run.activity, { inTurns: false });
          if (lastingOf(run.run, definitions) !== 'ongoing') continue;
          this.#keep(OUTSIDE, { ...run, definitions, round: NO_TURN.round });
        }
      })
      .catch((error: unknown) => {
        log.error('What lasts beyond the combat could not be kept.', error);
      });
  }

  /** Make all charts anew, as what makes them has changed. They go on where they stand. */
  refresh(): void {
    this.#work = this.#work
      .then(async () => {
        for (const [place, watched] of this.#watched) this.#watched.set(place, await this.#restore(watched));
      })
      .catch((error: unknown) => {
        log.error('The charts could not be made anew.', error);
      });
  }

  async #open(place: string): Promise<void> {
    if (!this.#watched.has(place)) this.#watched.set(place, await this.#restore(this.#store.read(place)?.runs));
  }

  async #follow(observation: Observation): Promise<void> {
    const { event, subject, card, hidden, moment } = observation;
    const places = [OUTSIDE, ...(moment ? [moment.combat] : [])];
    for (const place of this.#watched.keys()) if (!places.includes(place)) this.#watched.delete(place);
    for (const place of places) await this.#open(place);

    const own = placeOf(subject, moment?.combat);
    const resumes = event === 'activity.use' && this.#resume(own, observation);
    const before = this.#watched.get(own)?.findLast(({ actor }) => actor === subject);
    // An attack can be rolled without a card, or several times from one.
    const isNew =
      (event === 'activity.use' && !resumes) ||
      event === 'action.begun' ||
      (event === 'roll.attack' &&
        (before?.card !== card ||
          before?.run.instances.some(({ trace }) => trace.some(entry => entry.event === 'roll.attack'))));
    if (isNew && !hidden) await this.#begin(own, observation);

    // Everybody can read the record, so of a hidden roll it tells only that it was made.
    const told = hidden ? { ...observation, data: { kind: observation.data['kind'] } } : observation;
    const all = [...this.#watched].flatMap(([place, charts]) => charts.map(chart => [place, chart] as const));
    // Casting a spell again ends the Concentration on it from before, which goes by the same spell.
    const released = new Set<string>();
    for (const [place, watched] of all) {
      const spell = `${watched.actor} ${watched.activity.item}`;
      const surroundings: Surroundings = {
        definitions: watched.definitions,
        hasStatus,
        concerns: (happened, _instance, definition) =>
          currentSystem()?.uses.concerns(watched, definition, happened) === true &&
          !(definition.single && event === 'effect.removed' && released.has(spell)),
      };
      const isOurs = event !== 'activity.use' && event !== 'action.begun' && card === watched.card;
      let run = isOurs ? this.#target(watched, observation, surroundings) : watched.run;
      run = advance(run, told, surroundings);
      // Whoever was targeted before the area was placed, or was not, still is.
      if (event === 'area.placed' || event === 'area.skipped') run = passTargeting(run, watched, surroundings);
      const begins = isNew && place === own && watched.actor === subject && watched.card === card;
      const isChanged = run !== watched.run || begins;
      if (event === 'effect.removed' && sustains(watched) && !sustains({ ...watched, run })) released.add(spell);
      if (isChanged) this.#keep(place, { ...watched, run });
      this.#act(watched, run);
    }
  }

  /**
   * Go on with charts that waited until all their turns were taken, as what they are about is used.
   * @param place - Where they are kept
   * @param observation - The use
   * @param observation.subject - Whoever did it
   * @param observation.card - Its chat card
   * @param observation.targets - Whom it is aimed at
   * @param observation.data - What was used
   * @returns Whether there are such charts
   */
  #resume(place: string, { subject, card, targets, data }: Observation): boolean {
    const watched = this.#watched
      .get(place)
      ?.findLast(
        ({ actor, casting, activity, run: standing }) =>
          casting !== undefined &&
          actor === subject &&
          activity.item === data['item'] &&
          activity.id === data['activity'] &&
          currentSystem()?.uses.isReady(standing),
      );
    if (!watched || card === undefined) return false;
    const { definitions } = watched;
    const run = assign(watched.run, `${definitions[0]?.id ?? ''}.target`, 'target', targets, { definitions });
    this.#put(place, { ...watched, card, run });
    return true;
  }

  /**
   * Have done what charts that wait for the last of their turns have come to.
   * @param before - The charts as they were
   * @param before.casting - The ID of the effect that keeps them waiting
   * @param before.actor - The UUID of whoever does it
   * @param before.run - Their run as it was
   * @param run - Their run now
   */
  #act({ casting, actor, run: before }: FollowedUse, run: Run): void {
    if (casting === undefined || !progressOf(before)?.underway) return;
    const progress = progressOf(run);
    if (progress?.underway) return;
    this.#castings?.[progress?.complete ? 'complete' : 'end'](actor, casting);
  }

  /**
   * Take in what an event tells of the targets, before the charts follow it.
   * @param watched - The charts, which the event is about
   * @param observation - The event
   * @param surroundings - What the engine works with
   * @returns The run
   */
  #target(watched: FollowedUse, observation: Observation, surroundings: Surroundings): Run {
    const { event, subject, targets } = observation;
    const [source] = watched.definitions;
    const each = `${source?.id ?? ''}.target`;
    let { run } = watched;
    const known = run.instances[0]?.participants['target'] ?? [];

    if (event === 'targets.chosen') {
      // Without an area the card says whom it is about. With one they can be changed, until anything is rolled.
      const isOpen = source?.nodes.some(({ waitsFor }) => waitsFor?.for === 'targets') === true;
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

  async #begin(place: string, { event, subject, targets, card, data, moment }: Observation): Promise<void> {
    const { item, activity: id } = data;
    if (card === undefined || typeof item !== 'string' || typeof id !== 'string') return;
    const activity = { item, id };
    const held = event === 'action.begun';
    const definitions = await machinesOf(activity, { inTurns: place !== OUTSIDE, held });
    const [first] = definitions;
    if (!first) return;
    const run = startRun(first.id, { source: [subject], target: targets }, { definitions, hasStatus });
    const round = place === OUTSIDE || !moment ? NO_TURN.round : moment.round;
    const casting = held && { casting: card };
    this.#put(place, { actor: subject, card, round, activity, definitions, run, ...casting });
  }

  #keep(place: string, watched: FollowedUse): void {
    const { actor, card, round, activity, definitions, run, casting } = watched;
    const lasting = lastingOf(run, definitions);
    const recorded: RecordedRun = {
      actor,
      card,
      round,
      activity,
      run,
      ...(casting !== undefined && { casting }),
      ...(lasting && { lasting }),
    };
    this.#put(place, { ...recorded, definitions });
    this.#report(place, recorded);
  }

  #put(place: string, watched: FollowedUse): void {
    this.#watched.set(place, keepRun(this.#watched.get(place) ?? [], watched));
  }

  async #restore(runs: readonly RecordedRun[] = []): Promise<FollowedUse[]> {
    const watched: FollowedUse[] = [];
    for (const recorded of runs) {
      const definitions = await machinesOf(recorded.activity, {
        inTurns: recorded.round !== NO_TURN.round,
        held: recorded.casting !== undefined,
      });
      if (definitions.length > 0) watched.push({ ...recorded, definitions });
    }
    return watched;
  }
}
