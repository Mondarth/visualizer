import type { LongAction } from '@module/model/definitions/long-action';
import { budgetEachTurn, budgetFor } from '@module/model/definitions/vocabulary-5e';
import { ritualCasting } from './ritual';
import type { Dnd5eActivity } from './types';

/** What Foundry and dnd5e say about time. */
interface TimeConfig {
  /** `roundTime`: the seconds in a round, which is also the time from one turn of an actor to its next. dnd5e sets it to 6. */
  time?: { roundTime?: number };
  /** `conversion`: how many minutes a unit has. */
  DND5E?: { timeUnits?: Partial<Record<string, { conversion?: number }>> };
}

/** How many minutes longer a ritual takes than casting the spell otherwise. */
const RITUAL_MINUTES = 10;

/**
 * Work out whether an activity takes several turns, and how many.
 * @param activity - The activity
 * @param ritual - Whether it is a spell that is cast as a ritual
 * @returns What it takes, or `undefined` if it is done in one turn, or its length is not known
 */
function longActionOf(activity: Dnd5eActivity, ritual: boolean): LongAction | undefined {
  const { type, value } = activity.activation ?? {};
  const once = budgetFor(type);
  const budget = budgetEachTurn(type) ?? (ritual ? once : undefined);
  const { time, DND5E } = CONFIG as unknown as TimeConfig;
  const minutes = DND5E?.timeUnits?.[type ?? '']?.conversion;
  if (!budget || !time?.roundTime || (!once && !minutes)) return undefined;
  // Without an amount dnd5e takes it for one.
  const usual = once ? 1 : Math.ceil(((value ?? 1) * (minutes ?? 0) * 60) / time.roundTime);
  const turns = usual + (ritual ? Math.ceil((RITUAL_MINUTES * 60) / time.roundTime) : 0);
  if (turns < 2) return undefined;
  return { turns, budget, concentrates: activity.isSpell === true && !activity.requiresConcentration };
}

/** What an activity takes, for each way of using it that takes several turns. */
export interface LongActions {
  usual?: LongAction | undefined;
  ritual?: LongAction | undefined;
}

/**
 * Work out in which ways an activity takes several turns, and how many.
 * @param activity - The activity
 * @returns What each takes
 */
export const longActionsOf = (activity: Dnd5eActivity): LongActions => ({
  usual: longActionOf(activity, false),
  ritual: ritualCasting(activity) && longActionOf(activity, true),
});
