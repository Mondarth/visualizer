import { beforeEach, expect, test, vi } from 'vitest';

import { ruleOf } from '@dnd5e/defences';
import { findMachines } from '@dnd5e/find-machines';
import { healingBy, houseHealingOf } from '@dnd5e/healing';
import { registerHouseRules } from '@module/house-rules/settings';
import { createActivity, createItem } from '@mocks/dnd5e';
import { installFoundryMocks } from '@mocks/foundry';
import { loadDnd5e } from '@mocks/game-system';
import { FakeRoll } from '@mocks/live';

const drink = (cost: string) =>
  createActivity({
    id: cost,
    uuid: `Item.potion.Activity.${cost}`,
    type: 'heal',
    activation: { type: cost },
    labels: { damages: [{ formula: '2d4 + 2', damageType: 'healing' }] },
  });
const potion = (identifier = 'potion-of-healing') => {
  const item = createItem([drink('bonus'), drink('action')]);
  return { ...item, system: { ...item.system, identifier } };
};
const SET = 'MONDARTH-VISUALIZER-DND5E.HouseRules.Set.potion-as-action.Name';

beforeEach(async () => {
  const { game } = installFoundryMocks({ system: 'dnd5e' });
  registerHouseRules();
  loadDnd5e();
  await game.settings.set('mondarth-visualizer', 'houseRules', ['potion-as-action']);
  vi.stubGlobal('Roll', FakeRoll);
});

test('a change set on healing concerns the items it names, and says which use it is for', async () => {
  const change = { set: SET, part: { formula: '@healing.most' }, cost: 'action' };
  expect(houseHealingOf(drink('action'), potion())).toEqual({ ...change, paid: true });
  expect(houseHealingOf(drink('bonus'), potion())).toEqual({ ...change, paid: false });
  expect(houseHealingOf(drink('action'), potion('cure-wounds'))).toBeUndefined();
  expect(houseHealingOf(drink('action'), null)).toBeUndefined();
  expect(houseHealingOf(createActivity({ type: 'utility' }), potion())).toBeUndefined();

  vi.stubGlobal('fromUuidSync', () => potion());
  expect(ruleOf({ item: 'Item.potion', id: 'action' })?.house?.paid).toBe(true);
  await game.settings.set('mondarth-visualizer', 'houseRules', []);
  expect(ruleOf({ item: 'Item.potion', id: 'action' })?.house).toBeUndefined();
});

test('the chart of that use heals the most, and of the others what is rolled', async () => {
  vi.stubGlobal('fromUuidSync', () => potion());
  const amountOf = async (id: string): Promise<string> => JSON.stringify(await findMachines({ item: 'potion', id }));
  expect(await amountOf('action')).not.toContain('2d4');
  expect(await amountOf('bonus')).toContain('2d4');
});

test('what cannot be worked out stays as it is rolled', () => {
  const labels = {
    damages: [
      { formula: '2d4 + 2', damageType: 'healing' },
      { formula: 'odd', damageType: 'healing' },
      { damageType: 'healing' },
      { formula: '1d4', damageType: 'temphp' },
    ],
  };
  const activity = createActivity({ labels });
  const [first, ...others] = labels.damages;
  expect(healingBy(activity, { formula: '@healing.most' })).toEqual([{ ...first, formula: '10' }, ...others]);
  expect(healingBy(activity, { formula: '!' })).toEqual(labels.damages);
  expect(healingBy(createActivity({ labels: {} }), { formula: '@healing.most' })).toEqual([]);
});
