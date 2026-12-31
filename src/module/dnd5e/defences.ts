import type { DamageTrait, Defences } from '@module/compare/evidence';
import type { Dnd5eActor, Dnd5eDamageTrait } from './types';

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
  const { attributes, traits } = actor.system;
  const ac = attributes?.ac?.value;
  const threshold = attributes?.hp?.dt;
  return {
    ...(typeof ac === 'number' && { ac }),
    ...(typeof threshold === 'number' && { threshold }),
    immunity: traitOf(traits?.di),
    resistance: traitOf(traits?.dr),
    vulnerability: traitOf(traits?.dv),
    modifiers: Object.fromEntries(
      Object.entries(traits?.dm?.amount ?? {}).map(([type, formula]) => [type, amountOf(formula, actor)]),
    ),
    modifierBypasses: [...(traits?.dm?.bypasses ?? [])],
  };
}
