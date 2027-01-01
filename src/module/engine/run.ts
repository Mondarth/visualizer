import type { Activity } from '@module/model/compose';
import type { MachineDefinition, Role, Ruleset, Transition } from '@module/model/definition';
import type { EvaluationContext } from '@module/model/evaluate';
import { valueKey } from '@module/model/values';
import type { Configuration, MachineInstance, Observation, PendingWait, Run, TraceEntry } from '@module/model/runtime';
import type { Chart } from './chart';
import { chartOf } from './chart';
import type { Outcome, Outcomes } from './step';
import { begin, MOST_CONFIGURATIONS, react, settle } from './step';

/*
 * Runs machines without acting on the game: they follow what is observed. Everything here is a pure function of plain data.
 */

/** What the engine works with. */
export interface Surroundings {
  /** The definitions, including every one that another of them starts. */
  definitions: readonly MachineDefinition[];
  /** Reads a property of an actor, found by its UUID. */
  read?: (actor: string, path: string) => unknown;
  /** Whether an actor has a condition. */
  hasStatus?: (actor: string, status: string) => boolean | undefined;
  /** Tells whether an event is about an instance, where the actor alone does not say so. It is, if left out. */
  concerns?: (observation: Observation, instance: MachineInstance, definition: MachineDefinition) => boolean;
}

/** Something for the instances of a run to react to. */
type Stimulus =
  | { observation: Observation }
  /** One of them ended. `certain`: surely. */
  | { ended: MachineInstance; certain: boolean };

const standing = ({ active, values }: Configuration): string => JSON.stringify([active, values]);

/**
 * Bring what guards can read into the terms of an instance.
 * @param ruleset - Whose formulas and values count
 * @param participants - Who is in each role
 * @param surroundings - What the engine works with
 * @param event - The properties of the event
 * @returns The context
 */
function contextOf(
  ruleset: Ruleset,
  participants: MachineInstance['participants'],
  surroundings: Surroundings,
  event: Record<string, unknown> = {},
): EvaluationContext {
  const { read, hasStatus } = surroundings;
  // Several actors in a role can differ, so there is no one answer.
  const only = (role: Role): string | undefined =>
    participants[role]?.length === 1 ? participants[role][0] : undefined;
  return {
    ruleset,
    event,
    read: (role, path) => {
      const actor = only(role);
      return actor === undefined ? undefined : read?.(actor, path);
    },
    hasStatus: (role, status) => {
      const actor = only(role);
      return actor === undefined ? undefined : hasStatus?.(actor, status);
    },
  };
}

/**
 * Tell whether a machine has ended.
 * @param instance - The instance
 * @param definition - Its definition
 * @returns Whether it surely or possibly has, or `undefined` if not
 */
export function endOf(instance: MachineInstance, definition: MachineDefinition): Activity | undefined {
  const finals = chartOf(definition)
    .children(undefined)
    .filter(({ type }) => type === 'final');
  const ended = instance.possible.filter(({ active }) => finals.some(({ id }) => active.includes(id)));
  if (ended.length === 0) return undefined;
  return ended.length === instance.possible.length && !instance.incomplete ? 'certain' : 'possible';
}

/**
 * Find the final node that a machine ended in.
 * @param instance - The instance
 * @param definition - Its definition
 * @returns Its ID, or `undefined` if it has not surely ended in one
 */
function outcomeOf(instance: MachineInstance, definition: MachineDefinition | undefined): string | undefined {
  if (!definition || endOf(instance, definition) !== 'certain') return undefined;
  const reached = new Set(instance.possible.map(({ active }) => active[0]));
  return reached.size === 1 ? [...reached][0] : undefined;
}

/**
 * Tell whether anything lasts beyond what was done, such as an effect or Concentration.
 * @param run - The run
 * @param definitions - Its definitions
 * @returns Whether it still does, or `undefined` if nothing is known to have begun
 */
export function lastingOf(run: Run, definitions: readonly MachineDefinition[]): 'ongoing' | 'over' | undefined {
  const lasting = run.instances.flatMap(instance => {
    const definition = definitions.find(({ id }) => id === instance.definition);
    return definition && definition.kind !== 'activity' && instance.certain ? [endOf(instance, definition)] : [];
  });
  if (lasting.length === 0) return undefined;
  return lasting.every(end => end === 'certain') ? 'over' : 'ongoing';
}

/**
 * Find the active nodes of an instance.
 * @param instance - The instance
 * @returns Whether each surely or possibly is active, by ID
 */
export function activeNodes(instance: MachineInstance): Map<string, Activity> {
  const { possible } = instance;
  const certain = instance.certain && !instance.incomplete;
  const ids = new Set(possible.flatMap(({ active }) => active));
  return new Map(
    [...ids].map(id => [id, certain && possible.every(({ active }) => active.includes(id)) ? 'certain' : 'possible']),
  );
}

/**
 * Find who has to act for a run to go on.
 * @param run - The run
 * @param definitions - Its definitions
 * @returns Everybody who is, or may be, waited for
 */
export function waitsOf(run: Run, definitions: readonly MachineDefinition[]): PendingWait[] {
  return run.instances.flatMap(instance => {
    const active = activeNodes(instance);
    const nodes = definitions.find(({ id }) => id === instance.definition)?.nodes ?? [];
    return nodes.flatMap(({ id, waitsFor }) =>
      waitsFor && active.has(id)
        ? {
            ...waitsFor,
            instance: instance.id,
            node: id,
            participants: instance.participants[waitsFor.role] ?? [],
            certain: active.get(id) === 'certain',
          }
        : [],
    );
  });
}

/** Works on a run until nothing is left to do. */
class Work {
  readonly #surroundings: Surroundings;
  readonly #definitions: ReadonlyMap<string, MachineDefinition>;
  readonly #stimuli: Stimulus[] = [];
  instances: MachineInstance[];

  constructor(run: Run, surroundings: Surroundings) {
    this.#surroundings = surroundings;
    this.#definitions = new Map(surroundings.definitions.map(definition => [definition.id, definition]));
    this.instances = [...run.instances];
  }

  /**
   * Begin a machine.
   * @param definition - The ID of its definition. Nothing happens, if there is none
   * @param participants - Who is in each role
   * @param certain - Whether it surely begins
   * @param startedBy - The ID of the instance that starts it
   */
  begin(definition: string, participants: MachineInstance['participants'], certain: boolean, startedBy?: string): void {
    const known = this.#definitions.get(definition);
    if (!known) return;
    const instance: MachineInstance = {
      id: `${definition}#${String(1 + Math.max(-1, ...this.instances.map(({ id }) => Number(id.split('#').at(-1)))))}`,
      definition,
      participants,
      certain,
      possible: [],
      ...(startedBy !== undefined && { startedBy }),
      trace: [],
    };
    this.instances.push(instance);
    this.#arrive(instance, known, begin(chartOf(known), contextOf(known.ruleset, participants, this.#surroundings)));
  }

  /**
   * Let every instance react to something, and to whatever follows from that.
   * @param stimulus - What happened
   */
  handle(stimulus: Stimulus): void {
    this.#stimuli.push(stimulus);
    this.finish();
  }

  /** Handle what is left to handle, one after the other. */
  finish(): void {
    for (let next = this.#stimuli.shift(); next; next = this.#stimuli.shift()) {
      // What is started meanwhile has no part in what happened before it.
      for (const instance of [...this.instances]) this.#react(instance, next);
    }
  }

  #react(instance: MachineInstance, stimulus: Stimulus): void {
    const definition = this.#definitions.get(instance.definition);
    if (!definition || endOf(instance, definition) === 'certain') return;
    const observation = 'observation' in stimulus ? stimulus.observation : undefined;
    if (observation && this.#surroundings.concerns?.(observation, instance, definition) === false) return;

    const shares = (role: Role | undefined, actors: readonly string[]): boolean =>
      role === undefined || (instance.participants[role] ?? []).some(actor => actors.includes(actor));
    const chart = chartOf(definition);
    // Of a machine that ended, it can be asked how.
    const end =
      'ended' in stimulus ? outcomeOf(stimulus.ended, this.#definitions.get(stimulus.ended.definition)) : undefined;
    const data = observation?.data ?? (end === undefined ? {} : { outcome: end });
    const contextWith = (more: Record<string, unknown>): EvaluationContext =>
      contextOf(definition.ruleset, instance.participants, this.#surroundings, { ...data, ...more });
    const triggers = ({ trigger }: Transition): boolean => {
      if (!trigger) return false;
      if ('observation' in stimulus) {
        const { event, subject } = stimulus.observation;
        return trigger.event === event && shares(trigger.role, [subject]);
      }
      const { ended } = stimulus;
      return (
        trigger.event === 'machine.ended' &&
        trigger.machine === ended.definition &&
        shares(trigger.role, trigger.role === undefined ? [] : (ended.participants[trigger.role] ?? []))
      );
    };

    const explaining = new Set(definition.transitions.flatMap(({ id, explains }) => (explains ? id : [])));
    const isExplained = ({ taken }: Outcome): boolean => taken.some(id => explaining.has(id));
    const alternatives = observation?.alternatives ?? [];
    let { outcomes, incomplete } = this.#reactions(instance, chart, triggers, alternatives.map(contextWith), true);
    if (!outcomes.some(isExplained)) {
      ({ outcomes, incomplete } = this.#reactions(instance, chart, triggers, [contextWith({})]));
    }
    if (outcomes.some(isExplained)) outcomes = outcomes.filter(isExplained);
    if (outcomes.every(({ taken }) => taken.length === 0)) return;
    // If it is not sure that it happened, everything may also be as it was.
    if ('ended' in stimulus && !stimulus.certain) {
      outcomes.push(...instance.possible.map(before => ({ ...before, taken: [], starts: [] })));
    }
    this.#arrive(instance, definition, { outcomes, incomplete }, observation);
  }

  /**
   * Work out what can come of an event, from every way in which an instance can stand.
   * @param instance - The instance
   * @param chart - Its chart
   * @param triggers - Tells whether the event triggers a transition
   * @param contexts - What can be read, once for each thing that may be the case
   * @param onlyExplained - Whether to leave out what does not account for the event
   * @returns Where it can stand then
   */
  #reactions(
    instance: MachineInstance,
    chart: Chart,
    triggers: (transition: Transition) => boolean,
    contexts: readonly EvaluationContext[],
    onlyExplained = false,
  ): Outcomes {
    const outcomes: Outcome[] = [];
    const distinct = new Set<string>();
    let incomplete = instance.incomplete === true;
    for (const before of instance.possible) {
      for (const context of contexts) {
        // There is no use in working out more than are kept.
        if (distinct.size >= MOST_CONFIGURATIONS) return { outcomes, incomplete: true };
        const reaction = react(chart, before, triggers, context, onlyExplained);
        incomplete ||= reaction.incomplete;
        outcomes.push(...reaction.outcomes);
        for (const outcome of reaction.outcomes) distinct.add(standing(outcome));
      }
    }
    return { outcomes, incomplete };
  }

  /**
   * Bring an instance in line with what is known otherwise.
   * @param instance - The instance
   * @param most - The most that can be left of what it counts, by path
   */
  correct(instance: MachineInstance, most: Readonly<Record<string, number>>): void {
    const definition = this.#definitions.get(instance.definition);
    if (!definition) return;
    const limits = Object.entries(most).flatMap(([path, limit]) =>
      definition.roles.map(role => [valueKey(role, path), limit] as const),
    );
    const isOver = ({ values }: Configuration, [key, limit]: readonly [string, number]): boolean =>
      typeof values[key] === 'number' && values[key] > limit;
    const fitting = instance.possible.filter(way => !limits.some(limit => isOver(way, limit)));
    // If more was spent than anything seen explains, only the count can be right.
    const kept = (fitting.length > 0 ? fitting : instance.possible).map((way): Outcome => ({
      active: way.active,
      values: {
        ...way.values,
        ...Object.fromEntries(limits.filter(limit => isOver(way, limit))),
      },
      taken: [],
      starts: [],
    }));
    const context = contextOf(definition.ruleset, instance.participants, this.#surroundings);
    const { outcomes, incomplete } = settle(chartOf(definition), kept, context);
    this.#arrive(instance, definition, { outcomes, incomplete: incomplete || instance.incomplete === true });
  }

  /**
   * Note where an instance can stand now, and start what it starts.
   * @param before - The instance
   * @param definition - Its definition
   * @param result - What came of the step
   * @param result.outcomes - Where it can stand
   * @param result.incomplete - Whether some of that was left out
   * @param observation - What it reacted to
   */
  #arrive(
    before: MachineInstance,
    definition: MachineDefinition,
    { outcomes, incomplete }: Outcomes,
    observation?: Observation,
  ): void {
    const distinct = [...new Map(outcomes.map(outcome => [standing(outcome), outcome])).values()];
    const lacking = incomplete || distinct.length > MOST_CONFIGURATIONS;
    // What was left out may differ from all that was kept.
    const inAll = (test: (outcome: Outcome) => boolean): boolean => !lacking && outcomes.every(test);
    const transitions = new Set(outcomes.flatMap(({ taken }) => taken));
    const trace = [...transitions].map((transition): TraceEntry => {
      const triggered = definition.transitions.find(({ id }) => id === transition)?.trigger !== undefined;
      return {
        transition,
        certain: before.certain && inAll(({ taken }) => taken.includes(transition)),
        ...(triggered && { event: observation?.event ?? 'machine.ended' }),
        ...(triggered && observation && { ref: observation.provenance.ref }),
      };
    });
    const after: MachineInstance = {
      ...before,
      possible: distinct.slice(0, MOST_CONFIGURATIONS).map(({ active, values }) => ({ active, values })),
      ...(lacking && { incomplete: true }),
      trace: [...before.trace, ...trace],
    };
    this.instances = this.instances.map(known => (known.id === before.id ? after : known));

    const starts = new Map(outcomes.flatMap(outcome => outcome.starts.map(start => [JSON.stringify(start), start])));
    for (const [key, { machine, bind, forEach }] of starts) {
      const certain = before.certain && inAll(outcome => outcome.starts.some(start => JSON.stringify(start) === key));
      const bound = Object.fromEntries(
        Object.entries(bind).map(([role, from]) => [role, before.participants[from] ?? []]),
      );
      if (forEach === undefined) {
        this.begin(machine, bound, certain, before.id);
        continue;
      }
      const roles = Object.keys(bind).filter(role => bind[role] === forEach);
      const actors = before.participants[forEach] ?? [];
      // Nobody is known to be in that role, so one stands for whoever may be.
      for (const each of actors.length > 0 ? actors.map(actor => [actor]) : [[]]) {
        this.begin(machine, { ...bound, ...Object.fromEntries(roles.map(role => [role, each])) }, certain, before.id);
      }
    }

    const end = endOf(after, definition);
    if (!end || (before.possible.length > 0 && end === endOf(before, definition))) return;
    this.#stimuli.push({ ended: after, certain: after.certain && end === 'certain' });
  }
}

/**
 * Begin a run.
 * @param definition - The ID of the machine it begins with
 * @param participants - The UUIDs of the actors in each role
 * @param surroundings - What the engine works with
 * @returns The run, as far as it goes by itself
 */
export function startRun(
  definition: string,
  participants: MachineInstance['participants'],
  surroundings: Surroundings,
): Run {
  const work = new Work({ instances: [] }, surroundings);
  work.begin(definition, participants, true);
  work.finish();
  return { instances: work.instances };
}

/**
 * Change who is in a role that a machine runs once for each of. Whoever is in it already goes on as before.
 * @param run - The run
 * @param definition - The ID of the machine that runs once for each of them
 * @param role - The role
 * @param actors - The UUIDs of all actors in it
 * @param surroundings - What the engine works with
 * @returns The run with a machine for each of them, if it has got that far. The same object, if nothing changes
 */
export function assign(
  run: Run,
  definition: string,
  role: Role,
  actors: readonly string[],
  surroundings: Surroundings,
): Run {
  const inRole = ({ participants }: MachineInstance): string[] => participants[role] ?? [];
  const [first, ...others] = run.instances;
  if (!first || (inRole(first).length === actors.length && actors.every(actor => inRole(first).includes(actor)))) {
    return run;
  }
  const begun: MachineInstance = { ...first, participants: { ...first.participants, [role]: [...actors] } };
  const [example] = others.filter(instance => instance.definition === definition);
  if (!example) return { instances: [begun, ...others] };

  const staying = others.filter(
    instance => instance.definition !== definition || inRole(instance).some(actor => actors.includes(actor)),
  );
  const work = new Work({ instances: [begun, ...staying] }, surroundings);
  for (const actor of actors) {
    if (staying.some(instance => instance.definition === definition && inRole(instance).includes(actor))) continue;
    work.begin(definition, { ...example.participants, [role]: [actor] }, example.certain, example.startedBy);
  }
  work.finish();
  return { instances: work.instances };
}

/**
 * Let a run follow something that happened.
 * @param run - The run
 * @param observation - What happened
 * @param surroundings - What the engine works with
 * @returns The run after it. The same object, if it meant nothing to it
 */
export function advance(run: Run, observation: Observation, surroundings: Surroundings): Run {
  const work = new Work(run, surroundings);
  work.handle({ observation });
  const changed =
    work.instances.length !== run.instances.length ||
    work.instances.some((instance, index) => instance !== run.instances[index]);
  return changed ? { instances: work.instances } : run;
}

/**
 * Bring a run in line with what is known otherwise: what holds now, which its guards read again, and what was spent. Ways in which
 * less was spent are given up, if there are others.
 * @param run - The run
 * @param most - The most that can be left of what a machine counts, by its path, such as `turn.actions`
 * @param surroundings - What the engine works with
 * @returns The run after that
 */
export function correct(run: Run, most: Readonly<Record<string, number>>, surroundings: Surroundings): Run {
  const work = new Work(run, surroundings);
  for (const instance of run.instances) work.correct(instance, most);
  work.finish();
  return { instances: work.instances };
}
