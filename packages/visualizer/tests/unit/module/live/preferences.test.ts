import { describe, expect, test } from 'vitest';

import { carryOverPreferences, registerPreferences } from '@module/live/preferences';
import { installFoundryMocks } from '../../mocks/foundry';

describe('the scope of the turns window', () => {
  test('is the whole chart until the user chooses', async () => {
    const { game } = installFoundryMocks();
    const preferences = registerPreferences();
    await carryOverPreferences();
    expect(preferences.read().scope).toBe('whole');
    expect(game.settings.set).not.toHaveBeenCalled();
  });

  test.each([
    ['turns', 'whole'],
    ['part', 'current'],
    ['activity', 'current'],
  ])('carries over "%s" as "%s", once', async (show, scope) => {
    installFoundryMocks({ settings: { 'mondarth-visualizer.show': show } });
    const preferences = registerPreferences();
    await carryOverPreferences();
    expect(preferences.read().scope).toBe(scope);
    preferences.setScope('whole');
    await carryOverPreferences();
    expect(preferences.read().scope).toBe('whole');
  });
});

test('a section is left out, and shown again', () => {
  installFoundryMocks();
  const preferences = registerPreferences();
  preferences.setSection('turn', false);
  preferences.setSection('reaction', false);
  preferences.setSection('reaction', false);
  expect(preferences.read().hiddenSections).toEqual(['turn', 'reaction']);
  preferences.setSection('turn', true);
  expect(preferences.read().hiddenSections).toEqual(['reaction']);
});
