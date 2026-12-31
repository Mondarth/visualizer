import type { Dnd5eActivity, Dnd5eMessage } from './types';

/**
 * Tell whether an activity can cast its spell as a ritual.
 * @param activity - The activity
 * @returns `offered` if its caster can choose that instead of spending a slot, `only` if there is no other way
 */
export function ritualCasting(activity: Dnd5eActivity): 'offered' | 'only' | undefined {
  const { item, isSpell, requiresSpellSlot, consumption } = activity;
  if (!isSpell || !item?.system.properties?.has('ritual')) return undefined;
  if (item.system.method === 'ritual') return 'only';
  // A spell of an item, or of a feature, goes by what that says.
  if (!requiresSpellSlot || consumption.spellSlot === false || item.flags?.dnd5e?.cachedFor) return undefined;
  return 'offered';
}

/**
 * Read whether a spell was cast as a ritual. dnd5e does not ask that: its caster chooses to spend no slot. A slot that is not
 * spent because something else pays, such as an item's charges, makes no ritual.
 * @param message - The chat message of the use
 * @returns Whether it was, or `undefined` if it cannot be
 */
export function isRitual(message: Dnd5eMessage): boolean | undefined {
  const activity = message.type === 'usage' ? message.getAssociatedActivity() : undefined;
  const casting = activity && ritualCasting(activity);
  if (!casting) return undefined;
  const { actor = [], item = {} } = message.system.deltas ?? {};
  return casting === 'only' || (actor.length === 0 && Object.keys(item).length === 0);
}
