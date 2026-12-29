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
    elsewhere.hooks.run('ready');
    expect(elsewhere.hooks.on.mock.calls.map(([name]) => name)).not.toContain('createChatMessage');

    const { hooks } = await loadModule();
    hooks.run('ready');
    expect(hooks.on.mock.calls.map(([name]) => name)).toContain('createChatMessage');
  });
});
