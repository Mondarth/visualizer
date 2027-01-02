import type { Localize } from '@mondarth/visualizer-api';
import type { Dnd5eActivity, Dnd5eEffect, Dnd5eItem } from '@dnd5e/types';
import type { Guarded } from '@module/access/access';
import en5e from '../../../../dnd5e/src/lang/en.json';
import en from '../../../src/lang/en.json';

const texts = { ...en, ...en5e };

/**
 * Localize from the `en.json` of both modules, as Foundry would. A missing key comes back unchanged.
 * @param key - The key, or text
 * @param data - Values for the placeholders
 * @returns The text
 */
export const english: Localize = (key, data = {}) => {
  const found = key
    .split('.')
    .reduce<unknown>((group, part) => (group as Record<string, unknown> | undefined)?.[part], texts);
  return typeof found === 'string' ? found.replace(/\{(\w+)\}/g, (_match, name: string) => data[name] ?? '') : key;
};

/**
 * Create an effect.
 * @param effect - What differs from an effect that does nothing
 * @returns The effect
 */
export function createEffect(effect: Partial<Dnd5eEffect> = {}): Dnd5eEffect {
  return {
    uuid: 'Item.item.ActiveEffect.effect',
    name: 'Effect',
    statuses: new Set(),
    duration: { value: null },
    system: { changes: [] },
    ...effect,
  };
}

/**
 * Create an activity.
 * @param activity - What differs from a utility activity that does nothing
 * @returns The activity
 */
export function createActivity(activity: Partial<Dnd5eActivity> = {}): Dnd5eActivity {
  return {
    id: 'activity',
    uuid: 'Item.item.Activity.activity',
    type: 'utility',
    name: 'Activity',
    consumption: { targets: [] },
    requiresSpellSlot: false,
    requiresConcentration: false,
    target: { prompt: true, template: { type: '' } },
    effects: [],
    labels: {},
    ...activity,
  };
}

/** Bless, as in dnd5e's 2024 spells. */
export const bless = createActivity({
  uuid: 'Item.bless.Activity.cast',
  name: 'Cast',
  requiresSpellSlot: true,
  requiresConcentration: true,
  effects: [
    {
      getEffect: () =>
        createEffect({
          uuid: 'Item.bless.ActiveEffect.blessed',
          name: 'Blessed',
          duration: { value: 60 },
          system: {
            changes: ['abilities.save', 'mwak.attack', 'msak.attack', 'rsak.attack', 'rwak.attack'].map(key => ({
              key: `system.bonuses.${key}`,
              type: 'add',
              value: '1d4',
            })),
          },
        }),
    },
  ],
});

/** Identify, as in dnd5e's 2024 spells: cast for a minute, without lasting. */
export const identify = createActivity({
  uuid: 'Item.identify.Activity.cast',
  name: 'Cast',
  isSpell: true,
  requiresSpellSlot: true,
  activation: { type: 'minute', value: 1 },
  item: {
    uuid: 'Item.identify',
    name: 'Identify',
    system: { properties: new Set(['ritual']), method: 'spell' },
  },
});

/** The first save of a basilisk's Petrifying Gaze. */
export const petrifyingGaze = createActivity({
  uuid: 'Item.gaze.Activity.first',
  type: 'save',
  name: 'First Save',
  consumption: { targets: [{ type: 'itemUses', target: '', value: '1' }] },
  target: { prompt: true, template: { type: 'cone' } },
  effects: [
    {
      onSave: false,
      getEffect: () =>
        Promise.resolve(
          createEffect({
            uuid: 'Item.gaze.ActiveEffect.restrained',
            name: 'Restrained',
            statuses: new Set(['restrained']),
            duration: { value: 1 },
          }),
        ),
    },
  ],
  save: { ability: new Set(['con']), dc: { value: 12 } },
  damage: { onSave: 'none' },
});

/**
 * Create the part of an actor or item that decides who may see it.
 * @param observers - The IDs of the players who may observe it. A GM always may
 * @param parent - What it belongs to
 * @returns The part
 */
export function createGuarded(
  observers: string[] = [],
  parent: unknown = null,
): Guarded & { viewers: string[]; outsideCombat?: string } {
  // Its methods use `this`, so that they still work after it is copied into a larger mock.
  return {
    parent,
    viewers: [],
    inCompendium: false,
    testUserPermission: ({ id, isGM }: { id: string; isGM: boolean }) => isGM || observers.includes(id),
    getFlag(this: { viewers: string[] }, _scope: string, key: 'viewers') {
      return this[key];
    },
    setFlag(this: { viewers: string[] }, _scope: string, key: 'viewers', value: string[]) {
      this[key] = value;
      return Promise.resolve();
    },
    ...{
      unsetFlag(this: Record<string, unknown>, _scope: string, key: string) {
        Reflect.deleteProperty(this, key);
        return Promise.resolve();
      },
    },
  };
}

/**
 * Create an item with activities.
 * @param activities - The activities
 * @returns The item, which passes for one of Foundry's
 */
export function createItem(activities: Dnd5eActivity[]): Dnd5eItem {
  const data: Dnd5eItem = {
    uuid: 'Item.item',
    name: 'Bless',
    system: { activities: new Set(activities), source: { rules: '2024' } },
  };
  return Object.assign(new (Item as unknown as new () => object)(), createGuarded(), data);
}
