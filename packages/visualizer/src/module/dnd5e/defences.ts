import type { AppliedEffect, DamageTrait, Defences, Rule } from '@module/dnd5e/compare/evidence';
import { houseHealingOf } from './healing';
import { DESCRIBED } from './translate-activity';
import type { Dnd5eActivity, Dnd5eActor, Dnd5eDamageTrait, Dnd5eItem } from './types';

const traitOf = (trait: Dnd5eDamageTrait | undefined): DamageTrait => ({
  types: [...(trait?.value ?? [])],
  bypasses: [...(trait?.bypasses ?? [])],
});

/**
 * Work out what is added to damage. It can depend on the actor, such as on its Proficiency Bonus.
 * @param formula - The formula
 * @param actor - Whose it is
 * @returns The amount, or `null` if that cannot be told
 */
function amountOf(formula: string, actor: Dnd5eActor): number | null {
  if (formula.trim() !== '' && Number.isFinite(Number(formula))) return Number(formula);
  try {
    const roll = new Roll(formula, actor.getRollData?.());
    if (!roll.isDeterministic) return null;
    const { total } = roll.evaluateSync() as { total?: number };
    return total ?? null;
  } catch {
    return null;
  }
}

/**
 * Read what an actor has against damage at the moment.
 * @param uuid - The UUID of the actor
 * @returns Its defences, or `undefined` if there is no such actor
 */
export function defencesOf(uuid: string): Defences | undefined {
  const actor = fromUuidSync(uuid) as unknown as Dnd5eActor | null;
  if (!actor) return undefined;
  const { attributes, traits, resources } = actor.system;
  const { di, dr, dv, dm } = traits ?? {};
  // What somebody wrote about it, and midi-qol's own kinds of damage reduction.
  const special = [di, dr, dv].some(trait => trait?.custom) || Object.keys(dm?.midi ?? {}).length > 0;
  const ac = attributes?.ac?.value;
  const threshold = attributes?.hp?.dt;
  return {
    ...(typeof ac === 'number' && { ac }),
    ...(typeof threshold === 'number' && { threshold }),
    immunity: traitOf(di),
    resistance: traitOf(dr),
    vulnerability: traitOf(dv),
    modifiers: Object.fromEntries(
      Object.entries(dm?.amount ?? {}).map(([type, formula]) => [type, amountOf(formula, actor)]),
    ),
    modifierBypasses: [...(dm?.bypasses ?? [])],
    ...(special && { special }),
    ...((resources?.legres?.max ?? 0) > 0 && { legendaryResistance: true as const }),
  };
}

/**
 * Read which effects an activity gives its targets. Those that go to somebody else, depend on a level, or are kept in a
 * compendium are left out, as nothing certain can be said of them.
 * @param activity - The activity
 * @returns The effects
 */
function effectsOf(activity: Partial<Dnd5eActivity>): AppliedEffect[] {
  const { type, effects = [] } = activity;
  if (type === undefined || !DESCRIBED.has(type)) return [];
  return effects.flatMap(({ getEffect, onSave, level }) => {
    const effect = getEffect();
    if (!effect || effect instanceof Promise || typeof (level?.min ?? level?.max) === 'number') return [];
    const { uuid, name, transfer, flags } = effect;
    const isForOthers =
      transfer || effect.type === 'enchantment' || flags?.dae?.selfTarget || flags?.dae?.selfTargetAlways;
    return isForOthers ? [] : [{ id: uuid, name, ...(onSave && { onSave }) }];
  });
}

/**
 * Read what an activity does to its targets at the moment.
 * @param activity - Where to find it
 * @param activity.item - The UUID of its item
 * @param activity.id - Its own ID
 * @returns The rule, or `undefined` if there is no such activity
 */
export function ruleOf({ item, id }: { item: string; id: string }): Rule | undefined {
  const owner = fromUuidSync(item) as unknown as Dnd5eItem | null;
  const { system } = owner ?? {};
  const activity = [...(system?.activities ?? [])].find(known => known.id === id);
  if (!activity) return undefined;
  const { type, save, damage } = activity;
  const dc = save?.dc.value;
  const onSave = damage?.onSave;
  const effects = effectsOf(activity);
  const house = houseHealingOf(activity, owner);
  return {
    kind: type === 'attack' ? 'attack' : save ? 'save' : 'other',
    ...(typeof dc === 'number' && { dc }),
    onSave: onSave === 'half' || onSave === 'full' ? onSave : 'none',
    ...(effects.length > 0 && { effects }),
    ...(house && { house }),
  };
}

/**
 * Name a type of damage.
 * @param type - Its key in dnd5e
 * @returns Its name, or the key if dnd5e does not know it
 */
export function damageTypeName(type: string): string {
  const { DND5E } = CONFIG as { DND5E?: { damageTypes?: Record<string, { label?: string }> } };
  return (DND5E?.damageTypes?.[type]?.label ?? type).toLowerCase();
}
