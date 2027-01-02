import type { Capability } from '@module/dnd5e/definitions/vocabulary-5e';
import { budgetFor } from '@module/dnd5e/definitions/vocabulary-5e';
import type { Dnd5eActor } from './types';

/**
 * Work out what an actor's equipment, spells and activities make possible in its turn.
 * @param actor - The actor
 * @returns What it can do
 */
export function capabilitiesOf(actor: Dnd5eActor): Set<Capability> {
  const found = new Set<Capability>();
  let light = 0;
  for (const { type, system } of actor.items) {
    // Empty unless the actor has mastered the weapon.
    for (const { value } of system.masteryOptions ?? []) {
      if (value === 'cleave' && system.attackType === 'melee') found.add('cleave');
      if (value === 'nick') found.add('nick');
    }
    // It takes two of them, which can be a stack. Whether they are in hand is left out, as they can be drawn.
    if (type === 'weapon' && system.properties?.has('lgt')) light += system.quantity ?? 1;
    if ([...(system.activities ?? [])].some(({ activation }) => budgetFor(activation?.type) === 'bonusAction'))
      found.add('bonus-action');
  }
  if (light > 1) found.add('light-weapons');
  if (Object.values(actor.system.spells ?? {}).some(({ max }) => (max ?? 0) > 0)) found.add('spell-slots');
  return found;
}
