import type { Change, RuleSet } from '@mondarth/visualizer-api';
import { chartUnder, decidedBy } from '@mondarth/visualizer-api';
import { fireEvent, screen, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test } from 'vitest';

import { EditorApp, registerEditorMenu } from '@module/apps/editor-app';
import { activeRuleSets } from '@module/api/systems';
import { describeChange } from '@module/house-rules/describe';
import { knownNow } from '@module/house-rules/known';
import { registerHouseRules } from '@module/house-rules/settings';
import { houseRules5e } from '@dnd5e/definitions/sets-5e';
import { reaction2024, turn2024 } from '@dnd5e/definitions/turn-2024';
import { factsAt } from '@module/model/facts';
import { vocabularyOf } from '@module/model/vocabulary';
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
const look = (name: string): Promise<void> => userEvent.click(screen.getByRole('button', { name }));
// So that a test that fails leaves nothing for the next.
afterEach(() => {
  document.body.replaceChildren();
});
const active = (): string[] => activeRuleSets().map(({ id }) => id);

test('a GM turns a set on and off, and sees what it changes', async () => {
  const { hooks } = install();
  const app = new EditorApp();
  document.body.append(app.element);
  await app.render();

  const choice = screen.getByRole('checkbox', { name: 'Two Reactions each round' });
  expect(choice).not.toBeChecked();
  await look('Two Reactions each round');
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
  registerEditorMenu();
  expect(game.settings.registerMenu).toHaveBeenCalledExactlyOnceWith(
    'mondarth-visualizer',
    'editor',
    expect.objectContaining({ restricted: true, type: EditorApp }),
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
  const app = new EditorApp();
  document.body.append(app.element);
  await app.render();
  await look('Healing potions heal the most as an Action');
  expect(screen.getByText('Healing potions: Action as another way to use one')).toBeInTheDocument();
  expect(screen.getByText('Healing potions (Action): each heals the most that the dice can give')).toBeInTheDocument();
  await app.close();
});

describe('sets on journal pages', () => {
  const [two] = houseRules5e;
  if (!two) throw new Error('No sets');
  const PAGE = 'JournalEntry.mine.JournalEntryPage.quick';
  const pageOf = (more: object = {}, name = 'Quick reflexes', uuid = PAGE) => ({
    ...{ uuid, name, type: 'mondarth-visualizer.set', system: { ...two, ...more } },
  });
  const twice = (amount: number): object => ({ changes: [{ ...two.changes[0], value: { amount } }] });
  /**
   * Open the window in a world that has a journal with these pages.
   * @param pages - The pages
   * @returns What tests need
   */
  const open = async (...pages: object[]) => {
    const mocks = install();
    const { journal } = mocks.game;
    const put = (...now: object[]): void => {
      journal.contents = [{ name: 'My rules', pages: { contents: now } }];
      mocks.hooks.run('updateJournalEntryPage');
    };
    put(...pages);
    const app = new EditorApp();
    document.body.append(app.element);
    await app.render();
    return { put, app };
  };
  const reactions = (): number | undefined => vocabularyOf('2024')?.budgets.find(({ id }) => id === 'reaction')?.amount;
  const choice = (): HTMLElement => screen.getByRole('checkbox', { name: 'Quick reflexes' });

  test('are offered beside those of the module, if they are for this game system', async () => {
    const text = { ...pageOf(), name: 'Notes', type: 'text' };
    const edition = pageOf({ kind: 'system' }, 'D&D 2024 (copy)');
    const other = pageOf({ system: 'pf2e' }, 'Elsewhere');
    const { app } = await open(pageOf(), text, edition, other, pageOf({}, 'Another', `${PAGE}2`));
    const [mine, theirs] = screen
      .getAllByRole('group')
      .slice(0, 2)
      .map(group =>
        within(group)
          .getAllByRole('checkbox')
          .map(box => box.getAttribute('aria-label')),
      );
    expect(mine).toEqual(['Another', 'Quick reflexes']);
    expect(theirs).toHaveLength(houseRules5e.length);
    await look('Another');
    expect(screen.getByText('In the journal “My rules”')).toBeInTheDocument();
    await look('Two Reactions each round');
    expect(screen.getByText('Comes with mondarth-visualizer-dnd5e')).toBeInTheDocument();
    await app.close();
  });

  test('are in force as they were when they were applied', async () => {
    const { put, app } = await open(pageOf());
    await userEvent.click(choice());
    await look('Quick reflexes');
    expect([active(), reactions()]).toEqual([[PAGE], 2]);
    expect(activeRuleSets()[0]?.label).toBe('Quick reflexes');
    expect(screen.queryByRole('status')).toBeNull();

    put(pageOf(twice(3)));
    expect(await screen.findByRole('status')).toHaveTextContent('Its page was changed since it was applied.');
    expect(reactions()).toBe(2);
    await userEvent.click(screen.getByRole('button', { name: 'Apply changes' }));
    expect(reactions()).toBe(3);
    expect(screen.queryByRole('status')).toBeNull();
    await app.close();
  });

  test('keep their place when changes are applied', async () => {
    const { put, app } = await open(pageOf(), pageOf({}, 'Slow', `${PAGE}2`));
    await userEvent.click(choice());
    await userEvent.click(screen.getByRole('checkbox', { name: 'Slow' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Two Reactions each round' }));
    put(pageOf(twice(3)), pageOf({}, 'Slow', `${PAGE}2`));
    await look('Quick reflexes');
    await userEvent.click(await screen.findByRole('button', { name: 'Apply changes' }));
    expect(active()).toEqual([PAGE, `${PAGE}2`, 'two-reactions']);
    await app.close();
  });

  test('stay in force without their page, until they are turned off', async () => {
    const { put, app } = await open(pageOf());
    await userEvent.click(choice());
    await look('Quick reflexes');
    put();
    expect(await screen.findByRole('status')).toHaveTextContent('Its page is gone.');
    expect(reactions()).toBe(2);
    await userEvent.click(choice());
    expect([active(), reactions()]).toEqual([[], 1]);
    expect(screen.queryByRole('checkbox', { name: 'Quick reflexes' })).toBeNull();
    // What is no longer there cannot be looked at either.
    expect(screen.queryByRole('heading', { name: 'Quick reflexes' })).toBeNull();
    await app.close();
  });

  test('can be put in order, and always decide before those of a module', async () => {
    const SLOW = `${PAGE}2`;
    const { app } = await open(pageOf(twice(3)), pageOf(twice(4), 'Slow', SLOW));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Two Reactions each round' }));
    expect(reactions()).toBe(2);
    expect(screen.queryByRole('button', { name: /^Move/ })).toBeNull();
    await userEvent.click(choice());
    await userEvent.click(screen.getByRole('checkbox', { name: 'Slow' }));
    expect([active(), reactions()]).toEqual([[PAGE, SLOW, 'two-reactions'], 3]);

    const up = (): HTMLElement => screen.getByRole('button', { name: 'Move up: Slow' });
    expect(screen.getByRole('button', { name: 'Move down: Slow' })).toBeDisabled();
    await userEvent.click(up());
    expect([active(), reactions()]).toEqual([[SLOW, PAGE, 'two-reactions'], 4]);
    // It is at the top now, so the keyboard goes on from its box.
    expect(up()).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Slow' })).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'Move down: Slow' }));
    expect(active()).toEqual([PAGE, SLOW, 'two-reactions']);
    expect(up()).toBeEnabled();
    await app.close();
  });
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
  expect(changes.map(change => describeChange(change, knownNow(english)))).toEqual([
    'Reactions: 2 instead of 1',
    'Light: different',
    'Cleave: left out',
    'Action: different',
    'concentration.dc: different',
    'mine: 10',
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
    install();
    const [change] = once.changes;
    if (!change) throw new Error('No change');
    const line = "“Disengaged” also leads to “Provokes Opportunity Attacks”: Self leaves an enemy's reach";
    expect(describeChange(change, knownNow(english))).toBe(`Turn: ${line}`);
    expect(describeChange({ ...change, chart: 'gone' }, knownNow(english))).toMatch(
      /^gone: “leaving.disengaged” also leads/,
    );
  });
});

describe('the editor', () => {
  const open = async (): Promise<EditorApp> => {
    install();
    const app = new EditorApp();
    document.body.append(app.element);
    await app.render();
    return app;
  };

  test('shows the game system, which is locked', async () => {
    const app = await open();
    expect(screen.getByText(/^If two sets change the same thing/)).toBeInTheDocument();
    const system = screen.getAllByRole('group').at(-1) ?? document.body;
    expect(within(system).queryByRole('checkbox')).toBeNull();
    const [first] = within(system).getAllByRole('button');
    expect(within(system).getAllByRole('img', { name: 'Locked' })).toHaveLength(2);
    await userEvent.click(first ?? system);
    expect(first).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(first?.textContent ?? '?');
    expect(screen.getByRole('heading', { name: 'Rules' })).toBeInTheDocument();
    await app.close();
  });

  test('finds sets by what they change', async () => {
    const app = await open();
    const search = screen.getByRole('searchbox', { name: 'Search change sets' });
    expect(screen.getByText('None yet')).toBeInTheDocument();
    await userEvent.type(search, 'reactions: 2');
    expect(screen.getAllByRole('checkbox').map(box => box.getAttribute('aria-label'))).toEqual([
      'Two Reactions each round',
    ]);
    expect(screen.queryByText('None yet')).toBeNull();
    await userEvent.type(search, ' and more');
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('No change set has this.');
    await app.close();
  });

  test('has a left side that can be folded away, and made wider or narrower', async () => {
    const app = await open();
    const divider = (): HTMLElement => screen.getByRole('separator', { name: 'Width of the change sets' });
    const width = (): string | null => divider().getAttribute('aria-valuenow');
    divider().focus();
    await userEvent.keyboard('{ArrowRight}{ArrowRight}{ArrowLeft}x');
    expect(width()).toBe('300');
    expect(screen.getByRole('navigation', { name: 'Change sets' })).toHaveStyle({ width: '300px' });

    let isHeld = false;
    Object.assign(divider(), { setPointerCapture: () => (isHeld = true), hasPointerCapture: () => isHeld });
    const drag = async (movementX: number): Promise<void> => {
      const event = new Event('pointermove', { bubbles: true });
      await fireEvent(divider(), Object.assign(event, { movementX, pointerId: 1 }));
    };
    await drag(50);
    expect(width()).toBe('300');
    await fireEvent(divider(), Object.assign(new Event('pointerdown', { bubbles: true }), { pointerId: 1 }));
    await drag(50);
    expect(width()).toBe('350');
    await drag(-1000);
    expect(width()).toBe('180');

    const fold = screen.getByRole('button', { name: 'Change sets' });
    await userEvent.click(fold);
    expect(fold).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('navigation')).toBeNull();
    await userEvent.type(screen.getByRole('searchbox'), 'two');
    expect(screen.getByRole('navigation')).toBeInTheDocument();
    await app.close();
  });
});
