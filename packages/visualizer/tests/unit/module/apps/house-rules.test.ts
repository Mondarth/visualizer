import type { Change, RuleSet } from '@mondarth/visualizer-api';
import { chartUnder, decidedBy } from '@mondarth/visualizer-api';
import { render, screen } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { describe, expect, test } from 'vitest';

import HouseRules from '@component/HouseRules.svelte';
import { HouseRulesApp, registerHouseRulesMenu } from '@module/apps/house-rules-app';
import { activeRuleSets } from '@module/api/systems';
import { registerHouseRules } from '@module/house-rules/settings';
import { houseRules5e } from '@dnd5e/definitions/house-rules-5e';
import { reaction2024, turn2024 } from '@dnd5e/definitions/turn-2024';
import { factsAt } from '@module/model/facts';
import { validateDefinitions } from '@module/model/validate';
import { english } from '../../mocks/dnd5e';
import { installFoundryMocks } from '../../mocks/foundry';
import { loadDnd5e } from '../../mocks/game-system';

const install = (): ReturnType<typeof installFoundryMocks> => {
  const mocks = installFoundryMocks();
  mocks.game.i18n.localize.mockImplementation(english);
  mocks.game.i18n.format.mockImplementation(english);
  registerHouseRules();
  loadDnd5e();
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

test('only GMs get the window', () => {
  const { game } = install();
  registerHouseRulesMenu();
  expect(game.settings.registerMenu).toHaveBeenCalledExactlyOnceWith(
    'mondarth-visualizer',
    'houseRulesMenu',
    expect.objectContaining({ restricted: true, type: HouseRulesApp }),
  );
});

test('sets that no longer exist have no effect', async () => {
  const { game } = install();
  await game.settings.set('mondarth-visualizer', 'houseRules', ['gone', 'two-reactions']);
  expect(active()).toEqual(['two-reactions']);
});

test('the first set that changes something decides it', () => {
  const [two] = houseRules5e;
  if (!two) throw new Error('No sets');
  const label: RuleSet = {
    ...two,
    id: 'label',
    changes: [{ block: 'vocabulary', table: 'budgets', id: 'reaction', do: 'change', value: { label: 'Parry' } }],
  };
  expect(decidedBy([label, two], 'budgets', 'reaction', 'amount')).toBe(two);
  expect(decidedBy([label, two], 'budgets', 'reaction', 'label')).toBe(label);
  expect(decidedBy([label, two], 'budgets', 'action', 'amount')).toBeUndefined();
  expect(decidedBy([], 'budgets', 'reaction', 'amount')).toBeUndefined();
});

test('the window says what a healing potion does with an Action', async () => {
  install();
  const app = new HouseRulesApp();
  document.body.append(app.element);
  await app.render();
  expect(screen.getByText('Healing potions: Action as another way to use one')).toBeInTheDocument();
  expect(screen.getByText('Healing potions (Action): each heals the most that the dice can give')).toBeInTheDocument();
  await app.close();
});

test('the window names whatever a set changes, as the game system has it', async () => {
  const { game } = install();
  await game.settings.set('mondarth-visualizer', 'houseRules', ['two-reactions']);
  const [two] = houseRules5e;
  if (!two) throw new Error('No sets');
  const changes: Change[] = [
    ...two.changes,
    { block: 'rules', table: 'rules', id: 'light', do: 'change', value: { scope: {} } },
    { block: 'rules', table: 'rules', id: 'cleave', do: 'remove' },
    { block: 'vocabulary', table: 'budgets', id: 'action', do: 'change', value: { ownTurnOnly: true } },
    { block: 'formulas', table: 'formulas', id: 'concentration.dc', do: 'change', value: { formula: '10' } },
    { block: 'formulas', table: 'formulas', id: 'mine', do: 'add', value: { formula: '10' } },
  ];
  const control = { read: () => [{ set: { ...two, changes }, isOn: true }], turn: () => undefined };
  render(HouseRules, { charts: [turn2024()], control, text: english });
  expect(screen.getAllByRole('listitem').map(({ textContent }) => textContent)).toEqual([
    'Reactions: 2 instead of 1',
    'Light: different',
    'Cleave: left out',
    'Action: different',
    'concentration.dc: different',
    'mine',
  ]);
});

describe('transitions that a set adds', () => {
  const [once] = houseRules5e.filter(({ id }) => id === 'disengage-once');
  if (!once) throw new Error('No set');

  test('come from the first set that has them, which the state says', () => {
    const added = (...sets: RuleSet[]) =>
      chartUnder(turn2024(), sets).transitions.filter(({ id }) => id === 'leaving.used');
    expect(added({ ...once, label: 'Other' }, once)).toEqual([
      expect.objectContaining({ provenance: { origin: 'set', ref: 'Other' } }),
    ]);
    const chart = chartUnder(turn2024(), [once]);
    expect(validateDefinitions([chart])).toEqual([]);
    const fact = { about: 'set', role: 'self', label: once.label };
    expect(factsAt(chart, 'leaving.disengaged')).toEqual([fact]);
    expect(factsAt(turn2024(), 'leaving.disengaged')).toEqual([]);
  });

  test('are left out where they do not fit', () => {
    const chart = turn2024();
    expect(chartUnder(chart, [])).toBe(chart);
    expect(chartUnder(reaction2024, [once])).toBe(reaction2024);
    const [change] = once.changes;
    const lost = { ...once, changes: [{ ...change, value: { from: 'gone', to: 'acting' } }] as Change[] };
    expect(chartUnder(chart, [lost])).toEqual(chart);
  });

  test('can also be changed or taken away', () => {
    const chart = turn2024();
    const change = { block: 'charts', table: 'transitions', chart: 'turn-2024', id: 'leaving.disengage' } as const;
    const under = (...changes: Change[]) =>
      chartUnder(chart, [{ ...once, changes }]).transitions.find(({ id }) => id === change.id);
    expect(under({ ...change, do: 'remove' })).toBeUndefined();
    expect(under({ ...change, do: 'change', value: { trigger: { event: 'movement' } } })).toMatchObject({
      to: 'leaving.disengaged',
      trigger: { event: 'movement' },
      provenance: { origin: 'set' },
    });
  });

  test('are put into words, also for a chart that is not known', () => {
    const control = { read: () => [{ set: once, isOn: false }], turn: () => undefined };
    const { rerender } = render(HouseRules, { charts: [turn2024()], control, text: english });
    const line = "“Disengaged” also leads to “Provokes Opportunity Attacks”: Self leaves an enemy's reach";
    expect(screen.getByText(`Turn: ${line}`)).toBeInTheDocument();
    const lost = once.changes.map(change => ({ ...change, chart: 'gone' }));
    void rerender({ control: { ...control, read: () => [{ set: { ...once, changes: lost }, isOn: false }] } });
    return expect.poll(() => screen.queryByText(/^gone: “leaving.disengaged” also leads/)).not.toBeNull();
  });
});
