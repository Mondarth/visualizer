import { describe, expect, test } from 'vitest';

import { isRitual } from '@module/dnd5e/ritual';
import type { Dnd5eActivity, Dnd5eItem, Dnd5eMessage } from '@module/dnd5e/types';
import { createActivity, identify } from '../../mocks/dnd5e';

type Deltas = Dnd5eMessage['system']['deltas'];

/**
 * Cast a spell.
 * @param options - What differs from casting Identify without a slot
 * @param options.type - The type of the message
 * @param options.deltas - What it cost
 * @param options.activity - The activity
 * @param options.system - What the spell says
 * @param options.flags - The spell's flags
 * @returns The message
 */
const cast = (options: {
  type?: string;
  deltas?: Deltas;
  activity?: Partial<Dnd5eActivity>;
  system?: Partial<Dnd5eItem['system']>;
  flags?: NonNullable<Dnd5eItem['flags']>;
}): Dnd5eMessage => {
  const { type = 'usage', deltas = null, activity = {}, system = {}, flags = {} } = options;
  return {
    type,
    system: { deltas },
    getAssociatedActivity: () =>
      createActivity({
        ...identify,
        item: { uuid: '', name: '', system: { properties: new Set(['ritual']), method: 'spell', ...system }, flags },
        ...activity,
      }),
  } as unknown as Dnd5eMessage;
};
const slot = { actor: [{ keyPath: 'system.spells.spell1.value' }] };

describe('a ritual', () => {
  test.each([
    ['without a slot', {}],
    ['without any cost listed', { deltas: {} }],
    ['of a spell that is only a ritual', { system: { method: 'ritual' }, activity: { requiresSpellSlot: false } }],
  ])('is a spell cast %s', (_, options) => {
    expect(isRitual(cast(options))).toBe(true);
  });

  test.each([
    ['with a slot', { deltas: slot }],
    ['by the charges of an item', { deltas: { item: { wand: [{}] } } }],
  ])('is no spell cast %s', (_, options) => {
    expect(isRitual(cast(options))).toBe(false);
  });

  test.each([
    ['that takes no slot', { activity: { requiresSpellSlot: false } }],
    ['that something else pays for', { activity: { consumption: { targets: [], spellSlot: false } } }],
    ['through another item', { flags: { dnd5e: { cachedFor: 'Item.wand' } } }],
    ['that has no ritual', { system: { properties: new Set<string>() } }],
    ['if it is no spell', { activity: { isSpell: false } }],
    ['by its damage', { type: 'damage' }],
  ])('is out of the question for one %s', (_, options) => {
    expect(isRitual(cast(options))).toBeUndefined();
  });
});
