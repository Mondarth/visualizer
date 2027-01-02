import { screen, waitFor, within } from '@testing-library/svelte';
import userEvent from '@testing-library/user-event';
import { expect, test } from 'vitest';

import { currentSystem, loadSystem, offerSystem } from '@module/api/systems';
import { LiveTurnsApp } from '@module/apps/live-turns-app';
import { Comparisons } from '@module/compare/comparisons';
import { Differences, registerKeptCases } from '@module/compare/differences';
import { registerHouseRules } from '@module/house-rules/settings';
import { registerRecords } from '@module/live/foundry-ports';
import { LiveTurns } from '@module/live/live-turns';
import { registerPreferences } from '@module/live/preferences';
import { emptyRecord } from '@module/live/record';
import { registerOutsideRules } from '@module/outside/settings';
import { createGuarded, english } from '../../mocks/dnd5e';
import { installFoundryMocks } from '../../mocks/foundry';
import { createUse } from '../../mocks/live';
import { createComparison, describeThreeActions } from '../../mocks/three-actions';

const MISSED = { target: 'Actor.ogre', nodes: [], result: 'differs' as const };

test('the turn of a game unlike 5e shows with its own budget and its only chart', async () => {
  const { game, hooks } = installFoundryMocks({ system: 'three-actions' });
  game.i18n.localize.mockImplementation(english);
  game.i18n.format.mockImplementation(english);
  registerRecords();
  registerOutsideRules();
  registerHouseRules();
  registerKeptCases();
  const striker = { id: 'merric', name: 'Striker', actor: { ...createGuarded(), id: 'merric', uuid: 'Actor.merric' } };
  const combat = { id: 'combat', started: true, round: 1, combatant: striker, turns: [striker], combatants: [striker] };
  Object.assign(game, { combat, users: Object.assign([], { activeGM: {} }) });
  offerSystem('my-three-actions', describeThreeActions({ comparison: createComparison([MISSED]) }));
  loadSystem('my-three-actions');

  const turn = { round: 1, combatant: 'merric' };
  const uses = ['one', 'two'].map(id => createUse({ id, name: `Strike ${id}` }));
  const store = {
    read: (place: string) => (place === 'combat' ? { ...emptyRecord(), turns: [turn], uses } : undefined),
    write: () => Promise.resolve(),
  };
  const comparisons = new Comparisons(() => currentSystem()?.comparison);
  const app = new LiveTurnsApp(new LiveTurns(store, comparisons), registerPreferences(), new Differences(comparisons));
  document.body.append(app.element);
  await app.render({ force: true });

  expect(await screen.findByText('Efforts: 2 of 3 spent')).toBeInTheDocument();
  expect(screen.getByText('The next strike is at −10')).toBeInTheDocument();
  expect(screen.getByText(/strike 2/)).toBeInTheDocument();
  for (const word of [/Bonus Action/, /Reaction/]) expect(screen.queryByText(word)).toBeNull();
  const chart = await screen.findByRole('img', { name: 'Turn' });
  await waitFor(() => {
    expect(chart.querySelector('[data-node="acting"]')).toHaveAttribute('aria-current', 'step');
  });

  // What it compares is listed in its own words.
  expect(screen.getByText('Ogre: the strike should have missed')).toBeInTheDocument();

  // A GM can only limit what it has, by its own name.
  const allow = screen.getByRole('combobox', { name: 'Allow', hidden: true });
  expect(
    within(allow)
      .getAllByRole('option', { hidden: true })
      .map(({ textContent }) => textContent),
  ).toEqual(['Everything', 'A number of Efforts']);
  await userEvent.selectOptions(allow, 'A number of Efforts');
  hooks.run('updateSetting');
  expect(await screen.findByText('Outside combat: Efforts for each character: 1')).toBeInTheDocument();

  // Its only chart is hidden as a whole, and can be had back.
  await game.settings.set('mondarth-visualizer', 'hiddenCharts', { merric: ['whole-turn'] });
  await waitFor(() => {
    expect(screen.queryByRole('img', { name: 'Turn' })).toBeNull();
  });
  const left = screen.getByText('Hidden states (1)').closest('details');
  await userEvent.click(within(left as HTMLElement).getByRole('button', { name: 'Show Turn', hidden: true }));
  expect(await screen.findByRole('img', { name: 'Turn' })).toBeInTheDocument();
  await app.close();
});
