import type { Localize } from '@module/lib/localize';
import type { Expression, MachineDefinition, MachineNode, Transition } from '../definition';
import type { MultiattackItem, MultiattackPlan, Pool, Progress, Routine } from '../multiattack';

/** The state that a Multiattack is carried out in, inside that of the Attack action. */
export const MULTIATTACK = 'action.multiattack';

const LANG = 'MONDARTH-VISUALIZER.Turn';

const routineId = (routine: number): string => `${MULTIATTACK}.${routine}`;

/**
 * The state of a pool.
 * @param routine - The position of its routine
 * @param pool - Its position in that
 * @param left - What is left of it. `null`, if not known
 * @returns The ID of the state
 */
export function poolState(routine: number, pool: number, left: number | null): string {
  return `${routineId(routine)}.${pool}.${left === null ? 'open' : left === 0 ? 'spent' : `left-${left}`}`;
}

/**
 * Find the states a Multiattack is in.
 * @param plan - What it allows
 * @param progress - How far it has got
 * @returns The IDs, from the outside in. The first pool that something is left of comes last, as the one to look at
 */
export function multiattackStates(plan: MultiattackPlan, progress: Progress): string[] {
  const { routine, left } = progress;
  const pools = left.map((count, pool) => ({ id: poolState(routine, pool, count), done: count === 0 })).reverse();
  return [
    MULTIATTACK,
    ...(plan.routines.length > 1 ? [routineId(routine)] : []),
    ...pools.filter(({ done }) => done).map(({ id }) => id),
    ...pools.filter(({ done }) => !done).map(({ id }) => id),
  ];
}

const using = (items: readonly MultiattackItem[]): Expression => {
  const of = items.map(({ name }): Expression => ({
    op: 'compare',
    left: { event: 'item' },
    is: '=',
    right: { value: name },
  }));
  const [only] = of;
  return only && of.length === 1 ? only : { op: 'any', of };
};

/**
 * One pool, as a region that counts down. Something that takes the place of several attacks skips as many states.
 * @param pool - The pool
 * @param position - Its position
 * @param routine - The routine it belongs to
 * @param number - The position of that
 * @param parent - The node to put it in
 * @param text - Provides localized text
 * @returns The region's nodes and transitions
 */
function poolRegion(
  pool: Pool,
  position: number,
  routine: Routine,
  number: number,
  parent: string,
  text: Localize,
): Pick<MachineDefinition, 'nodes' | 'transitions'> {
  const { count, items, optional } = pool;
  const id = `${routineId(number)}.${position}`;
  const state = (left: number | null): string => poolState(number, position, left);
  const names = items?.map(({ name }) => name).join(` ${text(`${LANG}.Or`)} `) ?? text(`${LANG}.AnyAttack`);
  const start = count ?? null;
  const steps = count === undefined ? [null] : Array.from({ length: count }, (_step, index) => count - index);

  const uses = [
    { id: 'use', cost: 1, guard: items && using(items) },
    ...routine.replacements.flatMap(({ items: instead, cost, pools }, index) =>
      !pools || pools.includes(position) ? [{ id: `replace-${index}`, cost, guard: using(instead) }] : [],
    ),
  ];
  const nodes: MachineNode[] = [
    { id, type: 'region', label: optional ? text(`${LANG}.Optional`, { name: names }) : names, parent },
    { id: `${id}.initial`, type: 'initial', label: '', parent: id },
    ...steps.map((left): MachineNode => ({
      id: state(left),
      type: 'state',
      label: left === null ? text(`${LANG}.Available`) : text(`${LANG}.Left`, { count: `${left}` }),
      parent: id,
    })),
    ...(count === undefined
      ? []
      : [{ id: state(0), type: 'state', label: text(`${LANG}.Spent`), parent: id } satisfies MachineNode]),
  ];
  return {
    nodes,
    transitions: [
      { id: `${id}.begin`, from: `${id}.initial`, to: state(start) },
      ...steps.flatMap(left =>
        uses
          .filter(({ cost }) => left === null || cost <= left)
          .map(({ id: use, cost, guard }): Transition => ({
            id: `${state(left)}.${use}`,
            from: state(left),
            to: state(left === null ? null : left - cost),
            trigger: { event: 'activity.use', role: 'self' },
            ...(guard && { guard }),
            operations: [{ do: 'spend', role: 'self', resource: 'turn.attacks', amount: { value: cost } }],
          })),
      ),
    ],
  };
}

/**
 * What goes on in the Attack action while a Multiattack is carried out.
 * @param plan - What the Multiattack allows
 * @param text - Provides localized text
 * @returns The nodes and transitions, to go into the state of the Attack action
 */
export function multiattackMachine(
  plan: MultiattackPlan,
  text: Localize,
): Pick<MachineDefinition, 'nodes' | 'transitions'> {
  const choice = plan.routines.length > 1;
  const parts = plan.routines.map((routine, number) => {
    const parent = choice ? routineId(number) : MULTIATTACK;
    const regions = routine.pools.map((pool, position) => poolRegion(pool, position, routine, number, parent, text));
    const label = text(`${LANG}.Routine`, { number: `${number + 1}` });
    return {
      nodes: [
        ...(choice ? [{ id: parent, type: 'state', label, parent: MULTIATTACK } satisfies MachineNode] : []),
        ...regions.flatMap(({ nodes }) => nodes),
      ],
      transitions: [
        ...(choice ? [{ id: `${parent}.choose`, from: `${MULTIATTACK}.initial`, to: parent }] : []),
        ...regions.flatMap(({ transitions }) => transitions),
      ],
    };
  });
  return {
    nodes: [
      {
        id: MULTIATTACK,
        type: 'state',
        label: text('MONDARTH-VISUALIZER.Grant.multiattack'),
        parent: 'action.attacking',
      },
      ...(choice
        ? [{ id: `${MULTIATTACK}.initial`, type: 'initial', label: '', parent: MULTIATTACK } satisfies MachineNode]
        : []),
      ...parts.flatMap(({ nodes }) => nodes),
    ],
    transitions: parts.flatMap(({ transitions }) => transitions),
  };
}

/**
 * Find where to show what was used in a state. It can be held after the turn, and so outlast the Multiattack it was part
 * of, but not the Attack action around that.
 * @param definition - The machine of the turn
 * @param host - The state it was used in
 * @returns The state to show it in
 */
export function hostWithin(definition: MachineDefinition, host: string): string {
  const gone = host.startsWith(`${MULTIATTACK}.`) && !definition.nodes.some(({ id }) => id === host);
  return gone ? 'action.attacking' : host;
}
