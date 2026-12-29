/** Something a Multiattack makes available. */
export interface MultiattackItem {
  name: string;
  /** The IDs of the items that stand for it: several, for a feature that casts one of a number of spells. */
  ids: readonly string[];
}

/** A number of attacks, or other uses, to be made with certain items in any combination. */
export interface Pool {
  /** How many. Not known, if left out. */
  count?: number;
  /** What with. Any attack, if left out. */
  items?: readonly MultiattackItem[];
  /** Whether it can be left unused, or may not be available. */
  optional?: boolean;
}

/** Something to be used in place of attacks. */
export interface Replacement {
  items: readonly MultiattackItem[];
  /** How many attacks it takes the place of. */
  cost: number;
  /** How often that can be done. */
  times: number;
  /** The positions of the pools it can take attacks from. Any, if left out. */
  pools?: readonly number[];
}

/** One way to carry out a Multiattack. */
export interface Routine {
  pools: readonly Pool[];
  replacements: readonly Replacement[];
}

/** What a Multiattack allows: one of its routines. */
export interface MultiattackPlan {
  routines: readonly Routine[];
}

/** What is assumed of a Multiattack that cannot be read: any attacks, of an unknown number. */
export const UNKNOWN_MULTIATTACK: MultiattackPlan = { routines: [{ pools: [{}], replacements: [] }] };

/** How far a Multiattack has got, in one way of explaining it. */
export interface Progress {
  /** The position of the routine. */
  routine: number;
  /** What is left of each pool. `null`, if not known. */
  left: readonly (number | null)[];
  /** How often each replacement was used. */
  replaced: readonly number[];
}

/** What is matched with a plan: an item, and whether it made an attack. */
export interface PlannedUse {
  item: string | undefined;
  isAttack: boolean;
}

/** A step of a Multiattack. */
export interface Step {
  to: Progress;
  /** The pool it was made from. */
  pool: number;
}

/**
 * The ways a Multiattack can begin.
 * @param plan - What it allows
 * @returns One for each routine
 */
export function beginMultiattack(plan: MultiattackPlan): Progress[] {
  return plan.routines.map(({ pools, replacements }, routine) => ({
    routine,
    left: pools.map(({ count }) => count ?? null),
    replaced: replacements.map(() => 0),
  }));
}

/**
 * Take attacks away from pools, in every way there is.
 * @param left - What is left of each
 * @param cost - How many to take
 * @param from - The positions of the pools to take from
 * @returns What is left then, and the first pool that was taken from
 */
function take(
  left: Progress['left'],
  cost: number,
  from: readonly number[],
): { left: Progress['left']; pool: number }[] {
  return from.flatMap((pool, index) => {
    const has = left[pool];
    if (has === undefined || has === 0) return [];
    const rest = left.map((count, position) => (position === pool && count !== null ? count - 1 : count));
    // Pools are taken from in order, so that no combination comes up twice.
    return cost === 1
      ? [{ left: rest, pool }]
      : take(rest, cost - 1, from.slice(index)).map(more => ({ ...more, pool }));
  });
}

/**
 * Work out what using something does to a Multiattack.
 * @param plan - What it allows
 * @param progress - How far it has got
 * @param use - What is used
 * @returns Every way that it can be part of it. None, if it cannot
 */
export function stepMultiattack(plan: MultiattackPlan, progress: Progress, use: PlannedUse): Step[] {
  const routine = plan.routines[progress.routine];
  if (!routine) return [];
  const among = (items: readonly MultiattackItem[]): boolean =>
    use.item !== undefined && items.some(({ ids }) => ids.includes(use.item ?? ''));
  const pools = routine.pools.flatMap(({ items }, pool) => ((items ? among(items) : use.isAttack) ? [pool] : []));
  return [
    ...take(progress.left, 1, pools).map(({ left, pool }) => ({ to: { ...progress, left }, pool })),
    ...routine.replacements.flatMap(({ items, cost, times, pools: from }, position) => {
      if (!among(items) || (progress.replaced[position] ?? 0) >= times) return [];
      const replaced = progress.replaced.map((count, other) => (other === position ? count + 1 : count));
      const any = routine.pools.map((_pool, index) => index);
      return take(progress.left, cost, from ?? any).map(({ left, pool }) => ({
        to: { ...progress, left, replaced },
        pool,
      }));
    }),
  ];
}

/**
 * Count the attacks left.
 * @param plan - What the Multiattack allows
 * @param progress - How far it has got
 * @returns The least that still have to be made for it to be complete, and the most that can be. `null`, if not known
 */
export function attacksLeftIn(plan: MultiattackPlan, progress: Progress): { min: number; max: number } | null {
  const pools = plan.routines[progress.routine]?.pools ?? [];
  let min = 0;
  let max = 0;
  for (const [index, left] of progress.left.entries()) {
    if (left === null) return null;
    max += left;
    if (!pools[index]?.optional) min += left;
  }
  return { min, max };
}
