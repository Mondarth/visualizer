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
