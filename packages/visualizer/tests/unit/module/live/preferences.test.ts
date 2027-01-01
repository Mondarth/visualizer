import { describe, expect, test } from 'vitest';

import { carryOverPreferences, registerPreferences } from '@module/live/preferences';
import { installFoundryMocks } from '../../mocks/foundry';

describe('what the turns window shows', () => {
  test('is the whole turns until the user chooses', async () => {
    const { game } = installFoundryMocks();
    const preferences = registerPreferences();
    await carryOverPreferences();
    expect(preferences.read().show).toBe('turns');
    expect(game.settings.set).not.toHaveBeenCalled();
  });

  test.each([
    [{ focusOnAction: true }, 'part'],
    [{ trackActivity: true }, 'activity'],
    [{ focusOnAction: true, trackActivity: true }, 'activity'],
  ])('carries over %o as "%s"', async (former, show) => {
    installFoundryMocks({
      settings: Object.fromEntries(Object.entries(former).map(([name, on]) => [`mondarth-visualizer.${name}`, on])),
    });
    const preferences = registerPreferences();
    await carryOverPreferences();
    expect(preferences.read().show).toBe(show);
  });

  test('is carried over once only', async () => {
    installFoundryMocks({ settings: { 'mondarth-visualizer.trackActivity': true } });
    const preferences = registerPreferences();
    await carryOverPreferences();
    preferences.setShow('turns');
    await carryOverPreferences();
    expect(preferences.read().show).toBe('turns');
  });
});
