import type { MachineDefinition } from '../definition';
import type { Run } from '../runtime';
import { valueKey } from '../values';
import { concentration2024 } from './hold-person-2024';
import type { Budget } from './vocabulary-5e';

/** The ID of the machine of an action that takes several turns. */
export const LONG_ACTION = 'long-action';

/** The ID of that of casting a spell as a ritual, which can take several turns even if casting it otherwise does not. */
export const LONG_RITUAL = 'long-action-ritual';

/**
 * Tell whether a machine is that of an action that takes several turns. No more than one of an activity's is ever begun.
 * @param id - The ID of its definition
 * @returns Whether it is
 */
export const isLongAction = (id: string): boolean => id === LONG_ACTION || id === LONG_RITUAL;

/** What the machine counts: the turns it still takes. */
const LEFT = 'turn.longAction';

/** How to describe an action that takes several turns. */
export interface LongAction {
  /** How many turns it takes, the first included. */
  turns: number;
  /** What it takes one of on each of them. */
  budget: Budget;
  /** Whether it needs Concentration that nothing else about it begins. */
  concentrates: boolean;
}

/**
 * Make the machine of an action that takes several turns, such as casting for a minute. It begins in the actor's own turn, and
 * is complete as the last turn's Action is taken.
 * @param action - What it takes
 * @param action.turns - How many turns, the first included
 * @param action.budget - What it takes one of on each of them
 * @param action.concentrates - Whether it needs Concentration that nothing else about it begins
 * @param ruleset - The rules it belongs to
 * @param id - `LONG_ACTION` or `LONG_RITUAL`
 * @returns The machine
 */
export function longAction(
  { turns, budget, concentrates }: LongAction,
  ruleset: string,
  id = LONG_ACTION,
): MachineDefinition {
  return {
    id,
    label: `MONDARTH-VISUALIZER.Machine.${id === LONG_RITUAL ? 'LongRitual' : 'LongAction'}`,
    kind: 'lifecycle',
    ruleset,
    roles: ['source'],
    provenance: { origin: 'rules', ref: 'XPHB, Longer Casting Times' },
    nodes: [
      { id: 'initial', type: 'initial', label: '' },
      {
        id: 'underway',
        type: 'state',
        label: 'MONDARTH-VISUALIZER.Node.LongAction',
        ...(concentrates && { entry: [{ do: 'start', machine: concentration2024.id, bind: { source: 'source' } }] }),
      },
      { id: 'underway.initial', type: 'initial', label: '', parent: 'underway' },
      {
        id: 'acting',
        type: 'state',
        label: 'MONDARTH-VISUALIZER.Node.LongActionTurn',
        parent: 'underway',
        entry: [
          { do: 'spend', role: 'source', resource: budget, amount: { value: 1 } },
          { do: 'spend', role: 'source', resource: LEFT, amount: { value: 1 } },
        ],
      },
      { id: 'between', type: 'state', label: 'MONDARTH-VISUALIZER.Node.LongActionBetween', parent: 'underway' },
      { id: 'complete', type: 'final', label: 'MONDARTH-VISUALIZER.Node.Complete' },
      { id: 'failed', type: 'final', label: 'MONDARTH-VISUALIZER.Node.Failed' },
    ],
    transitions: [
      {
        id: 'begin',
        from: 'initial',
        to: 'underway',
        operations: [{ do: 'change', role: 'source', path: LEFT, mode: 'override', value: { value: turns } }],
      },
      { id: 'underway.begin', from: 'underway.initial', to: 'acting' },
      {
        id: 'completed',
        from: 'acting',
        to: 'complete',
        guard: { op: 'compare', left: { role: 'source', path: LEFT }, is: '<=', right: { value: 0 } },
      },
      // Whatever else takes the Action leaves none for this.
      {
        id: 'abandoned',
        from: 'acting',
        to: 'failed',
        trigger: { event: 'activity.use', role: 'source' },
        guard: { op: 'compare', left: { event: 'cost' }, is: '=', right: { value: budget } },
      },
      { id: 'paused', from: 'acting', to: 'between', trigger: { event: 'turn.end', role: 'source' } },
      {
        id: 'prevented',
        from: 'between',
        to: 'failed',
        trigger: { event: 'turn.start', role: 'source' },
        guard: { op: 'hasStatus', role: 'source', status: 'incapacitated' },
      },
      { id: 'continued', from: 'between', to: 'acting', trigger: { event: 'turn.start', role: 'source' } },
      // Whoever does it can stop at any time.
      { id: 'stopped', from: 'underway', to: 'failed', trigger: { event: 'effect.removed', role: 'source' } },
      {
        id: 'lost',
        from: 'underway',
        to: 'failed',
        trigger: { event: 'machine.ended', machine: concentration2024.id, role: 'source' },
      },
    ],
  };
}

/**
 * Make the machine of Concentration that lasts only for as long as an action that takes several turns.
 * @param actions - The IDs of the machines of those actions
 * @returns The machine
 */
export const longActionConcentration = (actions: readonly string[]): MachineDefinition => ({
  ...concentration2024,
  transitions: [
    ...concentration2024.transitions,
    ...actions.map(machine => ({
      id: `released.${machine}`,
      from: 'active',
      to: 'ended',
      trigger: { event: 'machine.ended', machine, role: 'source' },
    })),
  ],
});

/** How far an action that takes several turns has got. */
export interface Progress {
  /** The number of turns whose Action it took. */
  taken: number;
  of: number;
  /** Whether it still goes on, as far as is known. */
  underway: boolean;
  /** Whether it is complete, as far as is known. */
  complete: boolean;
  /** Whether the Action of its last turn may have gone to something else. */
  abandoned: boolean;
}

/**
 * Read how far an action that takes several turns has got.
 * @param run - The run that it is part of
 * @returns Its progress, or `undefined` if there is no such action in it
 */
export function progressOf(run: Run): Progress | undefined {
  const instance = run.instances.find(({ definition }) => isLongAction(definition));
  if (!instance) return undefined;
  const { possible, trace } = instance;
  // If it is not known whether it went on, it is counted as if it did.
  const left = Math.min(...possible.map(({ values }) => Number(values[valueKey('source', LEFT)])));
  const taken = 1 + trace.filter(({ transition }) => transition === 'continued').length;
  return {
    taken,
    of: taken + left,
    underway: possible.some(({ active }) => active.includes('underway')),
    complete: possible.some(({ active }) => active.includes('complete')),
    abandoned: trace.some(({ transition }) => transition === 'abandoned'),
  };
}
