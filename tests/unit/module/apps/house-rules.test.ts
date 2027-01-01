import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import HouseRules from '@component/HouseRules.svelte';
import { HouseRulesApp, registerHouseRulesMenu } from '@module/apps/house-rules-app';
import { activeRuleSets, registerHouseRules } from '@module/house-rules/settings';
import { houseRules5e } from '@module/model/definitions/house-rules-5e';
import { reaction2024, turn2024 } from '@module/model/definitions/turn-2024';
import { factsAt } from '@module/model/facts';
import { parseFormula } from '@module/model/formula';
import type { RuleSet } from '@module/model/rule-sets';
import { validateDefinitions } from '@module/model/validate';
import { amountsUnder, healingUnder, transitionsUnder, usesUnder, withTransitions } from '@module/model/rule-sets';
import { english } from '../../mocks/dnd5e';
import { installFoundryMocks } from '../../mocks/foundry';

const install = (system = 'dnd5e'): ReturnType<typeof installFoundryMocks> => {
  const mocks = installFoundryMocks({ system });
  mocks.game.i18n.localize.mockImplementation(english);
  mocks.game.i18n.format.mockImplementation(english);
  registerHouseRules();
  const { set } = mocks.game.settings;
  const store = set.getMockImplementation();
  set.mockImplementation(async (...setting) => {
    await store?.(...setting);
    mocks.hooks.run('updateSetting');
  });
  return mocks;
};
const active = (): string[] => activeRuleSets().map(({ id }) => id);

test('a GM turns a set on and off, and sees what it changes', async () => {
  const { hooks } = install();
  const app = new HouseRulesApp();
  document.body.append(app.element);
  await app.render();

  const choice = screen.getByRole('checkbox', { name: 'Two Reactions each round' });
  expect(choice).not.toBeChecked();
  expect(screen.getByText('Reactions: 2 instead of 1')).toBeInTheDocument();
  expect(active()).toEqual([]);
  await userEvent.click(choice);
  expect(active()).toEqual(['two-reactions']);
  expect(choice).toBeChecked();
  await userEvent.click(choice);
  expect(active()).toEqual([]);
  expect(choice).not.toBeChecked();

  await app.close();
  await expect.poll(() => hooks.off.mock.calls.map(([name]) => name)).toContain('updateSetting');
});

test('only GMs of this game system get the window', () => {
  const { game } = install();
  registerHouseRulesMenu();
  expect(game.settings.registerMenu).toHaveBeenCalledExactlyOnceWith(
    'mondarth-visualizer',
    'houseRulesMenu',
    expect.objectContaining({ restricted: true, type: HouseRulesApp }),
  );
  const other = install('other');
  registerHouseRulesMenu();
  expect(other.game.settings.registerMenu).not.toHaveBeenCalled();
});

test('sets for another game system, or that no longer exist, have no effect', async () => {
  const { game } = install();
  await game.settings.set('mondarth-visualizer', 'houseRules', ['gone', 'two-reactions']);
  expect(active()).toEqual(['two-reactions']);
  game.system.id = 'other';
  expect(active()).toEqual([]);
});

test('the first set that changes something decides it', () => {
  const [two] = houseRules5e;
  if (!two) throw new Error('No sets');
  const three: RuleSet = {
    ...two,
    id: 'three',
    changes: [{ block: 'vocabulary', table: 'budgets', id: 'reaction', amount: 3 }],
  };
  expect(amountsUnder([three, two]).reaction).toEqual({ amount: 3, set: three });
  expect(amountsUnder([two, three]).reaction).toEqual({ amount: 2, set: two });
  expect(amountsUnder([])).toEqual({});
});

test('a healing potion can be used with an Action, and then heals the most', async () => {
  install();
  const potion = houseRules5e.find(({ id }) => id === 'potion-as-action');
  if (!potion) throw new Error('No such set');
  for (const item of ['potion-of-healing', 'greater-potion-of-healing', 'potion-of-supreme-healing']) {
    expect(usesUnder([potion], item)).toEqual([{ cost: 'action', set: potion }]);
    expect(healingUnder([potion, { ...potion, id: 'later' }], item)).toEqual([
      { cost: 'action', formula: '@healing.most', set: potion },
    ]);
  }
  expect(usesUnder([potion], 'potion-of-growth')).toEqual([]);
  expect(healingUnder(houseRules5e, 'potion-of-growth')).toEqual([]);
  expect(amountsUnder([potion])).toEqual({});
  for (const change of potion.changes) {
    if (change.table === 'healing') expect(parseFormula(change.formula)).toBeDefined();
  }

  const app = new HouseRulesApp();
  document.body.append(app.element);
  await app.render();
  expect(screen.getByText('Healing potions: Action as another way to use one')).toBeInTheDocument();
  expect(screen.getByText('Healing potions (Action): each heals the most that the dice can give')).toBeInTheDocument();
  await app.close();
});

describe('transitions that a set adds', () => {
  const [once] = houseRules5e.filter(({ id }) => id === 'disengage-once');
  if (!once) throw new Error('No set');
  const added = transitionsUnder([once], 'turn-2024');

  test('come from the first set that has them, which the state says', () => {
    const other = { ...once, label: 'Other' };
    expect(transitionsUnder([other, once], 'turn-2024')).toEqual([
      expect.objectContaining({ id: 'leaving.used', provenance: { origin: 'set', ref: 'Other' } }),
    ]);
    expect(transitionsUnder([once], 'reaction-2024')).toEqual([]);
    const chart = withTransitions(turn2024(), added);
    expect(validateDefinitions([chart])).toEqual([]);
    const fact = { about: 'set', role: 'self', label: once.label };
    expect(factsAt(chart, 'leaving.disengaged')).toEqual([fact]);
    expect(factsAt(turn2024(), 'leaving.disengaged')).toEqual([]);
  });

  test('are left out where they do not fit', () => {
    const chart = turn2024();
    expect(withTransitions(chart)).toBe(chart);
    expect(withTransitions(reaction2024, added)).toBe(reaction2024);
    const twice = withTransitions(chart, added);
    expect(withTransitions(twice, added)).toBe(twice);
  });

  test('are put into words, also for a chart that is not known', () => {
    const control = { read: () => [{ set: once, isOn: false }], turn: () => undefined };
    const { rerender } = render(HouseRules, { control, text: english });
    const line = "“Disengaged” also leads to “Provokes Opportunity Attacks”: Self leaves an enemy's reach";
    expect(screen.getByText(`Turn: ${line}`)).toBeInTheDocument();
    const lost = once.changes.map(change => ({ ...change, chart: 'gone' })) as RuleSet['changes'];
    void rerender({ control: { ...control, read: () => [{ set: { ...once, changes: lost }, isOn: false }] } });
    return expect.poll(() => screen.queryByText(/^gone: “leaving.disengaged” also leads/)).not.toBeNull();
  });
});
