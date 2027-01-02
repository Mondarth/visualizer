import type { Expression, Operand, Operation, Transition } from '@mondarth/visualizer-api';
import type { MultiattackItem, MultiattackPlan, Routine } from '@module/dnd5e/multiattack';

/*
 * A Multiattack as following it takes. Its pools are drawn as regions side by side, but one attack can fit several of them and
 * counts for only one, which regions cannot settle among themselves. So each way to take from the pools is a transition of its own,
 * and all that changes is counted. The states of the pools are those of their counts.
 */

/** Where the number of the routine is kept. `NO_ROUTINE`, if no Multiattack is carried out. */
export const ROUTINE = 'turn.routine';
export const NO_ROUTINE = -1;
/** Where the attacks left in the Attack action are counted, whatever kind they are. */
const ATTACKS = 'turn.attacks';

/**
 * Where a pool is counted.
 * @param routine - The position of its routine
 * @param pool - Its position in that
 * @returns The path
 */
export const poolCount = (routine: number, pool: number): string => `turn.pool.${routine}.${pool}`;
const replacementCount = (routine: number, replacement: number): string => `turn.replace.${routine}.${replacement}`;

/** One way in which something used can count as part of a Multiattack. */
export interface MultiattackPart {
  /** Tells it from the others. */
  id: string;
  routine: number;
  /** The first pool that it takes from. */
  pool: number;
  /** What to use for it. Any attack, if left out. */
  items?: readonly MultiattackItem[];
  /** What it takes from each pool, by position. */
  takes: number[];
  /** The position of the replacement that it is, if it is one. */
  replacement?: number;
}

/**
 * Find every way to take a number of attacks from pools.
 * @param cost - The number
 * @param from - The positions of the pools
 * @param size - How many pools there are
 * @returns What to take from each
 */
function sharesOf(cost: number, from: readonly number[], size: number): number[][] {
  if (cost === 0) return [Array.from({ length: size }, () => 0)];
  return from.flatMap((pool, index) =>
    sharesOf(cost - 1, from.slice(index), size).map(share => share.map((n, at) => (at === pool ? n + 1 : n))),
  );
}

/**
 * Find every way in which something used can be part of a Multiattack.
 * @param plan - What it allows
 * @returns The ways, of all routines
 */
export function multiattackParts(plan: MultiattackPlan): MultiattackPart[] {
  return plan.routines.flatMap(({ pools, replacements }, routine) => {
    const size = pools.length;
    return [
      ...pools.map(({ items }, pool): MultiattackPart => ({
        id: `${routine}.${pool}`,
        routine,
        pool,
        ...(items && { items }),
        takes: pools.map((_pool, at) => Number(at === pool)),
      })),
      ...replacements.flatMap(({ items, cost, pools: from }, replacement) =>
        sharesOf(cost, from ?? pools.map((_pool, at) => at), size).map((takes): MultiattackPart => ({
          id: `${routine}.instead-${replacement}.${takes.join('-')}`,
          routine,
          pool: takes.findIndex(n => n > 0),
          items,
          takes,
          replacement,
        })),
      ),
    ];
  });
}

const own = (path: string): Operand => ({ role: 'self', path });
const is = (left: Operand, value: string | number): Expression => ({ op: 'compare', left, is: '=', right: { value } });
const set = (path: string, value: number): Operation => ({
  do: 'change',
  role: 'self',
  path,
  mode: 'override',
  value: { value },
});
const spend = (resource: string, amount = 1): Operation => ({
  do: 'spend',
  role: 'self',
  resource,
  amount: { value: amount },
});

/**
 * What beginning a routine sets.
 * @param routine - The routine
 * @param position - Its position
 * @returns The operations
 */
function beginning(routine: Routine, position: number): Operation[] {
  const { pools, replacements } = routine;
  const known = pools.flatMap(({ count }) => count ?? []);
  return [
    spend('turn.actions'),
    set(ROUTINE, position),
    // One more is always possible from a pool of an unknown number.
    set(ATTACKS, known.reduce((sum, count) => sum + count, 0) + Number(known.length < pools.length)),
    ...pools.flatMap(({ count }, pool) => (count === undefined ? [] : [set(poolCount(position, pool), count)])),
    ...replacements.map(({ times }, replacement) => set(replacementCount(position, replacement), times)),
  ];
}

/** That whatever may be left out is. Nobody says so. */
const LEAVES_THE_REST: Expression = {
  op: 'opaque',
  summary: 'the rest is left out',
  provenance: { origin: 'rules', ref: 'XMM, Multiattack' },
};

/**
 * Make the transitions of a Multiattack, which go on in the Attack action.
 * @param plan - What it allows
 * @returns The transitions
 */
export function followedMultiattack(plan: MultiattackPlan): Transition[] {
  const provenance = { origin: 'rules', ref: 'XMM, Multiattack' } as const;
  const declared = plan.routines.map((routine, position): Transition => ({
    id: `multiattack.${position}`,
    from: 'action.available',
    to: 'action.attacking',
    trigger: { event: 'activity.use', role: 'self' },
    guard: { op: 'all', of: [is({ event: 'identifier' }, 'multiattack'), is({ event: 'part' }, `${position}`)] },
    operations: beginning(routine, position),
    explains: true,
    provenance,
  }));
  const used = multiattackParts(plan).flatMap(({ id, routine, items, takes, replacement }): Transition[] => {
    const pools = plan.routines[routine]?.pools ?? [];
    const taking = [
      ...takes.flatMap((n, pool) =>
        n === 0 || pools[pool]?.count === undefined ? [] : [spend(poolCount(routine, pool), n), spend(ATTACKS, n)],
      ),
      ...(replacement === undefined ? [] : [spend(replacementCount(routine, replacement))]),
    ];
    const fits: Expression[] = [
      is({ event: 'part' }, id),
      ...(items
        ? [{ op: 'any', of: items.flatMap(({ ids }) => ids.map(item => is({ event: 'item' }, item))) } as const]
        : []),
    ];
    const [plain] = plan.routines.slice(routine);
    const going = (event: string): Transition => ({
      id: `multiattack.${id}.${event}`,
      from: 'action.attacking',
      to: 'action.attacking',
      trigger: { event, role: 'self' },
      guard: { op: 'all', of: [...fits, is(own(ROUTINE), routine)] },
      operations: taking,
      explains: true,
      provenance,
    });
    return [
      going('roll.attack'),
      ...(items ? [going('activity.use')] : []),
      // One that was not declared is recognized by its first attack.
      {
        id: `multiattack.${id}.begin`,
        from: 'action.available',
        to: 'action.attacking',
        trigger: { event: 'roll.attack', role: 'self' },
        guard: { op: 'all', of: fits },
        operations: [...(plain ? beginning(plain, routine) : []), ...taking],
        explains: true,
        provenance,
      },
    ];
  });
  const left = plan.routines.flatMap(({ pools }, routine): Transition[] => {
    if (!pools.some(({ optional }) => optional) || pools.some(({ count }) => count === undefined)) return [];
    const required = pools.flatMap(({ optional }, pool) => (optional ? [] : [is(own(poolCount(routine, pool)), 0)]));
    return [
      {
        id: `multiattack.${routine}.leave`,
        from: 'action.attacking',
        to: 'action.spent',
        guard: { op: 'all', of: [is(own(ROUTINE), routine), ...required, LEAVES_THE_REST] },
        provenance,
      },
    ];
  });
  return [...declared, ...used, ...left];
}
