import { beforeEach, describe, expect, test, vi } from 'vitest';

import type { FoundryMockOptions } from './mocks/foundry';
import { installFoundryMocks } from './mocks/foundry';

/**
 * Install the Foundry mocks and load a fresh copy of the module entry point.
 * @param options - Mock state
 * @returns Handles to the installed mocks
 */
async function loadModule(options: FoundryMockOptions = {}) {
  const mocks = installFoundryMocks(options);
  vi.resetModules();
  await import('../../src/index');
  return mocks;
}

describe('module entry point', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });

  test('does nothing until Foundry fires init', async () => {
    const { hooks } = await loadModule();

    expect(hooks.once.mock.calls.map(([name]) => name)).toEqual(['init', 'ready']);
    expect(hooks.on).toHaveBeenCalledTimes(2);
    expect(console.info).not.toHaveBeenCalled();
  });

  test('announces itself on init', async () => {
    const { hooks } = await loadModule();

    hooks.run('init');

    expect(console.info).toHaveBeenCalledExactlyOnceWith('mondarth-visualizer |', 'Initializing');
  });

  test('only initializes once', async () => {
    const { hooks } = await loadModule();

    hooks.run('init');
    hooks.run('init');

    expect(console.info).toHaveBeenCalledOnce();
  });

  test('follows play once Foundry is ready, in dnd5e only', async () => {
    const elsewhere = await loadModule({ system: 'pf2e' });
    elsewhere.hooks.run('init');
    elsewhere.hooks.run('ready');
    expect(elsewhere.hooks.on.mock.calls.map(([name]) => name)).not.toContain('createChatMessage');

    const { hooks } = await loadModule();
    hooks.run('init');
    hooks.run('ready');
    expect(hooks.on.mock.calls.map(([name]) => name)).toContain('createChatMessage');
  });

  test('reports a former display option that cannot be carried over, and goes on', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { game, hooks } = await loadModule({ settings: { 'mondarth-visualizer.trackActivity': true } });
    game.settings.set.mockRejectedValue(new Error('Not saved'));
    hooks.run('init');
    hooks.run('ready');
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalledOnce();
    });
    expect(hooks.on.mock.calls.map(([name]) => name)).toContain('createChatMessage');
  });

  test('compares damage with what was expected, for a GM only', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    vi.stubGlobal('fromUuidSync', () => null);
    vi.stubGlobal('foundry', { ...foundry, applications: { ...foundry.applications, instances: new Map() } });
    for (const isGM of [true, false]) {
      const { hooks } = await loadModule({ isGM });
      CONFIG.debug.hooks = true;
      hooks.run('init');
      hooks.run('ready');
      const note = { message: 'ChatMessage.roll', card: 'card', amount: 7 };
      hooks.run('updateActor', { uuid: 'Actor.bear' }, {}, { 'mondarth-visualizer': note }, 'gm');
    }

    const written = debug.mock.calls.map(([, what]) => what as unknown);
    expect(written).toEqual(['damage.applied', 'compared', 'damage.applied']);
  });

  test('writes what happens to the console while hooks are being debugged', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const { hooks } = await loadModule();
    CONFIG.debug.hooks = true;
    hooks.run('init');
    hooks.run('ready');

    hooks.run('dnd5e.damageActor', { uuid: 'Actor.bear' }, { hp: -7, temp: 0, total: -7 }, {}, 'gm');

    expect(debug).toHaveBeenCalledExactlyOnceWith(
      'mondarth-visualizer |',
      'damage.taken',
      expect.objectContaining({ subject: 'Actor.bear' }),
    );
  });
});
