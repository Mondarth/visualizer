import type { GameSystem } from '@mondarth/visualizer-api';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createGuarded } from '../../mocks/dnd5e';
import { installFoundryMocks } from '../../mocks/foundry';
import { describeThreeActions, editionOf, threeActionRules, threeActions } from '../../mocks/three-actions';

const MODULE = 'my-three-actions';
const SWORD = createGuarded();
const describeSystem = (more: Partial<GameSystem> = {}): GameSystem => {
  const system = describeThreeActions(more);
  system.documents.asItem = document => (document === SWORD ? (SWORD as never) : undefined);
  return system;
};
const BROKEN = editionOf({ vocabulary: { ...threeActions, activations: [{ id: 'quick', pays: 'gold' }] } });

/**
 * Open the API of a module that has just been loaded.
 * @param system - The ID of the world's game system
 * @param isGM - Whether the user is a GM
 * @returns What tests need
 */
async function open(system = 'three-actions', isGM = true) {
  const mocks = installFoundryMocks({ system, isGM, modules: { 'mondarth-visualizer': { active: true } } });
  vi.resetModules();
  const { openApi } = await import('@module/api/api');
  const { currentSystem } = await import('@module/api/systems');
  const { vocabularyOf } = await import('@module/model/vocabulary');
  const { rulesOf } = await import('@module/model/rules');
  const loaded = vi.fn();
  const ready = vi.fn();
  mocks.hooks.once('mondarth-visualizer.ready', ready);
  openApi(loaded);
  const { api } = game.modules.get('mondarth-visualizer') ?? {};
  if (!api) throw new Error('There is no API');
  const load = (id = MODULE): void => {
    mocks.hooks.run('mondarth-visualizer.moduleReady', id);
  };
  return { ...mocks, api, ready, loaded, load, currentSystem, vocabularyOf, rulesOf };
}

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});

describe('the API', () => {
  test('is passed on with the hook, and can be asked for later', async () => {
    const { api, ready } = await open();
    expect(ready).toHaveBeenCalledExactlyOnceWith(api);
  });

  test('uses what a module registered only once the module is ready', async () => {
    const { api, load, loaded, currentSystem, vocabularyOf } = await open();
    const system = describeSystem();
    api.registerSystem(MODULE, system);
    expect(currentSystem()).toBeUndefined();
    expect(vocabularyOf(threeActions.id)).toBeUndefined();

    load();
    expect(currentSystem()).toBe(system);
    expect(vocabularyOf(threeActions.id)).toEqual(threeActions);
    expect(loaded).toHaveBeenCalledExactlyOnceWith(system);
  });

  test('has no use for a module that registered nothing, or another game system', async () => {
    const { api, load, loaded } = await open('dnd5e');
    api.registerSystem(MODULE, describeSystem());
    load();
    load('unknown');
    expect(loaded).not.toHaveBeenCalled();
  });

  test('makes menu entries for the items that the game system knows of', async () => {
    const { api, load } = await open();
    expect(api.itemMenuEntry(SWORD)).toBeUndefined();
    api.registerSystem(MODULE, describeSystem());
    load();
    expect(api.itemMenuEntry(SWORD)).toMatchObject({ label: 'MONDARTH-VISUALIZER.Diagram.Show' });
    expect(api.itemMenuEntry(createGuarded())).toBeUndefined();
  });

  test('asks the game system about what is used, and does without an answer', async () => {
    const { api, load } = await open();
    const { machinesOf } = await import('@module/api/systems');
    const activity = { item: 'Item.sword', id: 'strike' };
    expect(await machinesOf(activity)).toEqual([]);

    const system = describeSystem();
    const charts = [{ id: 'strike' }] as never;
    system.documents.machinesOf = vi.fn(() => Promise.resolve(charts));
    api.registerSystem(MODULE, system);
    load();
    expect(await machinesOf(activity, { held: true })).toBe(charts);
    expect(system.documents.machinesOf).toHaveBeenCalledExactlyOnceWith(activity, { held: true });
  });

  test('replaces as a whole what the module registered before', async () => {
    const { api, load, rulesOf, vocabularyOf } = await open();
    api.registerSystem(MODULE, describeSystem());
    load();
    expect(rulesOf(threeActions.id)).not.toHaveLength(0);

    const renamed = { ...threeActions, id: 'four-actions' };
    api.registerSystem(MODULE, describeSystem({ editions: [editionOf({ vocabulary: renamed })] }));
    load();
    expect(vocabularyOf('four-actions')).toEqual(renamed);
    expect(vocabularyOf(threeActions.id)).toBeUndefined();
    expect(rulesOf(threeActions.id)).toHaveLength(0);
  });

  test.each([true, false])('keeps what was there if the new has errors, and tells a GM (%s)', async isGM => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { api, load, loaded, currentSystem, rulesOf, vocabularyOf, ui: shown } = await open(undefined, isGM);
    const system = describeSystem();
    api.registerSystem(MODULE, system);
    load();
    const good = editionOf({ vocabulary: { ...threeActions, id: 'good' } });
    api.registerSystem(MODULE, describeSystem({ editions: [good, BROKEN] }));
    load();

    expect(currentSystem()).toBe(system);
    expect(vocabularyOf(threeActions.id)).toEqual(threeActions);
    expect(rulesOf(threeActions.id)).toEqual(threeActionRules);
    expect(vocabularyOf('good')).toBeUndefined();
    expect(loaded).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledOnce();
    expect(shown.notifications.error).toHaveBeenCalledTimes(isGM ? 1 : 0);
  });

  test('takes a game system from one module only', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { api, load, loaded, currentSystem } = await open();
    const system = describeSystem();
    api.registerSystem(MODULE, system);
    load();
    api.registerSystem('another', describeSystem());
    load('another');
    expect(currentSystem()).toBe(system);
    expect(loaded).toHaveBeenCalledOnce();
    expect(error).toHaveBeenCalledOnce();
  });
});

test('5e is loaded with no more than the modules that are active', async () => {
  const { describeDnd5e } = await import('@dnd5e/register');
  const { connect } = await import('@dnd5e/visualizer');
  const { shared } = await import('@module/api/shared');
  connect(shared);
  installFoundryMocks();
  expect(describeDnd5e({ itemMenuEntry: () => undefined }).events.map(({ id }) => id)).toEqual(['dnd5e']);
  installFoundryMocks({ modules: { 'midi-qol': { active: true } } });
  expect(describeDnd5e({ itemMenuEntry: () => undefined }).events.map(({ id }) => id)).toEqual(['dnd5e', 'midi-qol']);
});
