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
  await import('../../../dnd5e/src/index');
  const begin = (): void => {
    for (const hook of ['init', 'setup', 'ready'] as const) mocks.hooks.run(hook);
  };
  return { ...mocks, begin };
}

describe('module entry point', () => {
  beforeEach(() => {
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });

  test('does nothing until Foundry fires init', async () => {
    const { hooks } = await loadModule();

    expect(hooks.once.mock.calls.map(([name]) => name)).toEqual(['init', 'setup', 'init', 'mondarth-visualizer.ready']);
    expect(hooks.on).toHaveBeenCalledTimes(4);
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
    const warn = vi.fn();
    vi.stubGlobal('ui', { notifications: { warn } });
    elsewhere.begin();
    expect(elsewhere.hooks.on.mock.calls.map(([name]) => name)).not.toContain('createChatMessage');
    expect(elsewhere.game.settings.registerMenu).not.toHaveBeenCalled();
    expect(console.info).toHaveBeenLastCalledWith('mondarth-visualizer |', 'No module describes pf2e.');
    expect(warn).toHaveBeenCalledExactlyOnceWith('MONDARTH-VISUALIZER.Api.NoSystem', { format: { system: 'pf2e' } });

    const { hooks, begin } = await loadModule();
    begin();
    expect(hooks.on.mock.calls.map(([name]) => name)).toContain('createChatMessage');
  });

  test('does not tell a player that nothing describes the game system', async () => {
    const { begin } = await loadModule({ system: 'pf2e', isGM: false });
    const warn = vi.fn();
    vi.stubGlobal('ui', { notifications: { warn } });
    begin();
    expect(warn).not.toHaveBeenCalled();
  });

  test('reports a former display option that cannot be carried over, and goes on', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { game, hooks, begin } = await loadModule({ settings: { 'mondarth-visualizer.show': 'activity' } });
    game.settings.set.mockRejectedValue(new Error('Not saved'));
    begin();
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalledOnce();
    });
    expect(hooks.on.mock.calls.map(([name]) => name)).toContain('createChatMessage');
  });

  test('loads a game system again without listening twice, and renders what is open again', async () => {
    const { hooks, begin } = await loadModule();
    begin();
    const count = (name: string): number =>
      hooks.on.mock.calls.filter(([hook]) => hook === name).length -
      hooks.off.mock.calls.filter(([hook]) => hook === name).length;
    const before = count('createChatMessage');
    const { SvelteApp } = await import('@module/apps/svelte-app');
    class Open extends SvelteApp {
      prepareContent = vi.fn();
      override render = vi.fn();
    }
    const [open, other, tracker] = [new Open(), { render: vi.fn() }, { render: vi.fn() }];
    const instances = new Map<string, object>([
      ['open', open],
      ['other', other],
    ]);
    vi.stubGlobal('foundry', { ...foundry, applications: { ...foundry.applications, instances } });
    Object.assign(ui, { combat: tracker });

    hooks.run('mondarth-visualizer.moduleReady', 'mondarth-visualizer-dnd5e');

    expect(before).toBeGreaterThan(0);
    expect(count('createChatMessage')).toBe(before);
    expect(open.render).toHaveBeenCalledOnce();
    expect(tracker.render).toHaveBeenCalledOnce();
    expect(other.render).not.toHaveBeenCalled();
  });

  test('compares damage with what was expected, for a GM only', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    vi.stubGlobal('fromUuidSync', () => null);
    vi.stubGlobal('foundry', { ...foundry, applications: { ...foundry.applications, instances: new Map() } });
    for (const isGM of [true, false]) {
      const { hooks, begin } = await loadModule({ isGM });
      CONFIG.debug.hooks = true;
      begin();
      const note = { message: 'ChatMessage.roll', card: 'card', amount: 7 };
      hooks.run('updateActor', { uuid: 'Actor.bear' }, {}, { 'mondarth-visualizer-dnd5e': note }, 'gm');
    }

    const written = debug.mock.calls.map(([, what]) => what as unknown);
    expect(written).toEqual(['damage.applied', 'compared', 'damage.applied']);
  });

  test('writes what happens to the console while hooks are being debugged', async () => {
    const debug = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    const { hooks, begin } = await loadModule();
    CONFIG.debug.hooks = true;
    begin();

    hooks.run('dnd5e.damageActor', { uuid: 'Actor.bear' }, { hp: -7, temp: 0, total: -7 }, {}, 'gm');

    expect(debug).toHaveBeenCalledExactlyOnceWith(
      'mondarth-visualizer |',
      'damage.taken',
      expect.objectContaining({ subject: 'Actor.bear' }),
    );
  });
});
