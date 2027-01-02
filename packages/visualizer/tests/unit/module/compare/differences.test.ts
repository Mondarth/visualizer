import type { Case } from '@mondarth/visualizer-api';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import type { Compared, KeptCase } from '@module/compare/differences';
import { Differences, KEPT_CASES, registerKeptCases } from '@module/compare/differences';
import { installFoundryMocks } from '../../mocks/foundry';

const createCase = (id: string): Case => ({
  id,
  at: '2026-12-31T12:00:00.000Z',
  item: '',
  source: '',
  names: {},
  findings: [{ target: 'Actor.bear', nodes: [], result: 'differs' }],
});
const compared = (differing: () => Case[]): Compared => ({
  differing,
  describe: ({ target, result }, { nameOf }) => ({ label: nameOf(target), value: result }),
  actorsIn: ({ target }) => [target],
  modules: [],
});

describe('the list of differences', () => {
  let mocks: ReturnType<typeof installFoundryMocks>;
  let cases: Case[];
  let list: Differences;

  beforeEach(() => {
    mocks = installFoundryMocks();
    registerKeptCases();
    cases = [createCase('one')];
    list = new Differences(compared(() => cases));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  test('keeps the latest cases only', async () => {
    for (let index = 0; index <= KEPT_CASES; index++) {
      cases = [createCase(String(index))];
      await list.keep(String(index));
    }
    const { current, kept } = list.read();
    expect(current).toEqual([]);
    expect(kept).toHaveLength(KEPT_CASES);
    expect(kept[0]?.id).toBe('50');
    expect(kept.at(-1)?.id).toBe('1');
  });

  test('says so if a case cannot be kept, and goes on listing it', async () => {
    mocks.game.settings.set.mockRejectedValue(new Error('No room'));
    await list.keep('one');
    expect(mocks.ui.notifications.error).toHaveBeenCalledOnce();
    const { current, kept } = list.read();
    expect(current[0]?.title).toMatch(/Unnamed$/);
    expect(kept).toEqual([]);
  });

  test('says so if a report cannot be copied', async () => {
    Object.assign(mocks.game, { clipboard: { copyPlainText: () => Promise.reject(new Error('Refused')) } });
    await list.copy('one');
    expect(mocks.ui.notifications.error).toHaveBeenCalledOnce();
    expect(mocks.ui.notifications.info).not.toHaveBeenCalled();
  });

  test('passes over what is not on it any more', async () => {
    cases = [];
    await list.keep('one');
    await list.copy('one');
    expect(mocks.game.settings.set).not.toHaveBeenCalled();
    expect(mocks.ui.notifications.info).not.toHaveBeenCalled();
  });

  test('shows only what was kept of this game system', async () => {
    const { system, ...former } = { ...createCase('former'), system: 'dnd5e', versions: {} };
    const other: KeptCase = { ...createCase('other'), system: 'three-actions', versions: {} };
    await game.settings.set('mondarth-visualizer', 'keptCases', [other, former as KeptCase]);
    const shown = (): string[] => list.read().kept.map(({ id }) => id);
    expect(system).toBe(game.system.id);
    expect(shown()).toEqual(['former']);
    await list.keep('one');
    expect(shown()).toEqual(['one', 'former']);
    await list.forget('one');
    expect(game.settings.get('mondarth-visualizer', 'keptCases')).toEqual([other, former]);
  });
});
