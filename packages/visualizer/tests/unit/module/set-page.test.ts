import { screen, within } from '@testing-library/svelte';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { editions5e, houseRules5e } from '@dnd5e/definitions/sets-5e';
import { SET_PAGE, SetData } from '@module/set-page/data';
import { registerSetPages, SetPageSheet } from '@module/set-page/sheet';
import { english } from '../mocks/dnd5e';
import { installFoundryMocks } from '../mocks/foundry';
import { loadDnd5e } from '../mocks/game-system';

beforeEach(() => {
  const { game } = installFoundryMocks();
  game.i18n.localize.mockImplementation(english);
  game.i18n.format.mockImplementation(english);
});

/**
 * Show a page as Foundry does.
 * @param name - What it is called
 * @param system - The set on it
 * @param title - Whether its name is shown
 * @param mode - Whether it is shown within its journal, or by itself to edit it
 * @returns The sheet
 */
async function show(name: string, system: object, title = { show: true }, mode = 'view'): Promise<SetPageSheet> {
  const sheet = new SetPageSheet({ document: { name, title, system }, mode } as never);
  document.body.append(sheet.element);
  await sheet.render({ force: true });
  return sheet;
}

let open: SetPageSheet | undefined;
afterEach(async () => {
  await open?.close();
  open = undefined;
});

test('a page says what homebrew changes, and goes with its window', async () => {
  loadDnd5e();
  const [two] = houseRules5e;
  const sheet = await show('Two Reactions', two ?? {});
  expect(screen.getByRole('heading', { level: 1, name: 'Two Reactions' })).toBeVisible();
  expect(screen.getByText('Homebrew: changes how the game is played.')).toBeVisible();
  expect(screen.getByText('Reactions: 2 instead of 1')).toBeVisible();
  // Shown again after a change, it replaces what was there.
  await sheet.render({ force: true });
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  await sheet.close();
  expect(screen.queryByRole('heading')).toBeNull();
});

test('a page of the game system has all of it, by what it is about', async () => {
  loadDnd5e();
  open = await show('D&D 2024', editions5e[0] ?? {});
  expect(screen.getByText('The game system, version 1. It cannot be changed.')).toBeVisible();
  const partOf = (name: string): HTMLElement =>
    (screen.getByRole('heading', { level: 2, name }).nextElementSibling as HTMLElement | null) ?? expect.fail();
  expect(within(partOf('What there is a limited number of')).getByText(/^Reactions: 1/)).toBeVisible();
  const takes = within(partOf('What using something takes'));
  expect(takes.getByText(/^bonus: Bonus Action/)).toBeVisible();
  expect(takes.getByText(/^minute: Action/)).toBeVisible();
  expect(within(partOf('Formulas')).getByText(/^concentration\.dc: min\(30/)).toBeVisible();
  const rules = within(partOf('Rules'));
  expect(rules.getByText('great-weapon-master')).toBeVisible();
  expect(rules.getByText(/^The rules do not say which of the two weapons/)).toBeVisible();
  // Every heading has a name, and no text is left as its key.
  expect(document.body.textContent).not.toContain('MONDARTH-VISUALIZER');
});

test('a page of another edition names the one that it shares names with', async () => {
  open = await show('D&D 2014', editions5e[1] ?? {}, { show: false });
  expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
  expect(screen.getByText('It has the vocabulary of 2024 as well.')).toBeVisible();
});

test('the name can be changed in the window of the page, also where the page does not show it', async () => {
  const [two] = houseRules5e;
  open = await show('Quick reflexes', two ?? {}, { show: false }, 'edit');
  // Foundry saves the field of this name by itself.
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveValue('Quick reflexes');
  expect(screen.getByRole('textbox', { name: 'Name' })).toHaveAttribute('name', 'name');
  await open.close();
  open = await show('Quick reflexes', two ?? {});
  expect(screen.queryByRole('textbox')).toBeNull();
});

test('a new page is empty, and can be read before a game system is loaded', async () => {
  vi.resetModules();
  const { SetPageSheet: Fresh } = await import('@module/set-page/sheet');
  const sheet = new Fresh({
    document: { name: 'Mine', title: { show: true }, system: { kind: 'homebrew', hint: '', changes: [] } },
  } as never);
  document.body.append(sheet.element);
  await sheet.render({ force: true });
  expect(screen.getByText('It changes nothing.')).toBeVisible();
  await sheet.close();
});

test('Foundry knows the pages, and what they keep', () => {
  class Field {
    constructor(readonly options?: unknown) {}
  }
  const fields = { ArrayField: Field, NumberField: Field, ObjectField: Field, StringField: Field };
  vi.stubGlobal('foundry', { ...foundry, data: { fields } });
  registerSetPages();
  expect(CONFIG.JournalEntryPage.dataModels[SET_PAGE]).toBe(SetData);
  expect(foundry.applications.apps.DocumentSheetConfig.registerSheet).toHaveBeenLastCalledWith(
    JournalEntryPage,
    'mondarth-visualizer',
    SetPageSheet,
    expect.objectContaining({ types: ['mondarth-visualizer.set'], makeDefault: true }),
  );
  // All that a set has, but for its name.
  const kept = new Set(Object.keys(SetData.defineSchema()));
  const sets = [...editions5e, ...houseRules5e].flatMap(set => Object.keys(set));
  expect(sets.filter(field => field !== 'label' && !kept.has(field))).toEqual([]);
});
