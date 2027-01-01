import { beforeEach, describe, expect, test, vi } from 'vitest';

import type { Judgement } from '@module/compare/compare';
import type { Case } from '@module/compare/comparisons';
import { Comparisons } from '@module/compare/comparisons';
import { Differences, KEPT_CASES, registerKeptCases, reportOf } from '@module/compare/differences';
import type { Observation } from '@module/model/runtime';
import { english } from '../../mocks/dnd5e';
import { installFoundryMocks } from '../../mocks/foundry';
import { listen } from '../../mocks/game-system';

const NONE = { types: [], bypasses: [] };
const CARE = { asks: true, endsOnFailure: false, endsOnDrop: false, clears: true };
const CONCENTRATION = {
  damageTypeName: String,
  careOf: () => CARE,
  remnantsOf: () => [{ target: 'Actor.bear', name: 'Bless' }],
};
const createCase = (id: string): Case => ({
  id,
  at: '2026-12-31T12:00:00.000Z',
  item: '',
  source: '',
  names: {},
  findings: [
    {
      target: 'Actor.bear',
      step: 'damage',
      nodes: [],
      result: 'differs',
      reasons: [],
      expected: 9,
      actual: 18,
      parts: [],
      share: 1,
    },
  ],
  evidence: { id: 1, card: id, damage: {}, targets: {} },
  events: [],
});

describe('the list of differences', () => {
  let mocks: ReturnType<typeof installFoundryMocks>;
  let cases: Case[];
  let list: Differences;

  beforeEach(() => {
    mocks = installFoundryMocks();
    registerKeptCases();
    cases = [createCase('one')];
    list = new Differences({ differing: () => cases });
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
});

test('a card that is cleared for another attack says nothing of the one before', () => {
  installFoundryMocks();
  let judgement: Judgement = {
    applied: true,
    finished: true,
    targets: { 'Actor.bear': { hit: true, uncannyDodge: true } },
  };
  const defences = {
    ac: 11,
    immunity: NONE,
    resistance: NONE,
    vulnerability: NONE,
    modifiers: {},
    modifierBypasses: [],
  };
  const comparisons = new Comparisons(
    () => ({
      ...CONCENTRATION,
      defencesOf: () => defences,
      ruleOf: () => ({ kind: 'attack', onSave: 'none' }),
      judge: () => judgement,
    }),
    uuid => uuid,
  );
  const hear = (event: Observation['event'], data: object, subject = 'Actor.merric'): void => {
    const targets = subject === 'Actor.merric' ? ['Actor.bear'] : [];
    const provenance = { origin: 'midi-qol' as const, ref: 'ChatMessage.card' };
    const common = { item: 'Item.halberd', activity: 'attack', ...data };
    comparisons.hear({ event, subject, targets, card: 'card', certainty: 'recorded', provenance, data: common });
  };
  hear('roll.attack', { total: 15 });
  hear('roll.damage', { parts: [{ amount: 10, type: 'slashing', properties: [] }] });
  hear('damage.applied', { amount: 5, message: 'ChatMessage.card' }, 'Actor.bear');
  expect(comparisons.of('card').map(({ result }) => result)).toEqual(['expected', 'explained']);

  comparisons.start(listen);
  judgement = { applied: false, finished: false, targets: {} };
  (Hooks as unknown as ReturnType<typeof installFoundryMocks>['hooks']).run('updateChatMessage', { id: 'card' });
  expect(comparisons.of('card').map(({ result }) => result)).toEqual(['expected', 'explained']);
});

test('two attacks from one card at the same moment are two cases', () => {
  installFoundryMocks();
  vi.useFakeTimers();
  const comparisons = new Comparisons(
    () => ({
      ...CONCENTRATION,
      defencesOf: () => ({
        ac: 11,
        immunity: NONE,
        resistance: NONE,
        vulnerability: NONE,
        modifiers: {},
        modifierBypasses: [],
      }),
      ruleOf: () => ({ kind: 'attack', onSave: 'none' }),
    }),
    uuid => uuid,
  );
  const common = { subject: 'Actor.merric', targets: ['Actor.bear'], card: 'card', certainty: 'recorded' as const };
  const provenance = { origin: 'dnd5e' as const, ref: 'ChatMessage.roll' };
  const activity = { item: 'Item.halberd', activity: 'attack' };
  for (let attack = 0; attack < 2; attack++) {
    comparisons.hear({ ...common, provenance, event: 'roll.attack', data: { ...activity, total: 3, hit: true } });
    comparisons.hear({ ...common, provenance, event: 'roll.damage', data: { ...activity, parts: [] } });
  }
  vi.useRealTimers();
  expect(new Set(comparisons.differing().map(({ id }) => id)).size).toBe(2);
});

test('Concentration is listed among the others by time, and a report names nobody', () => {
  installFoundryMocks();
  vi.useFakeTimers();
  const comparisons = new Comparisons(
    () => ({ ...CONCENTRATION, defencesOf: () => undefined, ruleOf: () => undefined }),
    uuid => uuid,
  );
  const hear = (event: Observation['event'], data: Record<string, unknown>): void => {
    const provenance = { origin: 'foundry' as const, ref: 'deleteActiveEffect' };
    comparisons.hear({ event, subject: 'Actor.merric', targets: [], certainty: 'recorded', provenance, data });
  };
  hear('concentration.damaged', { effects: ['held'], item: 'Item.bless', card: 'card', damage: { amount: 7 } });
  vi.advanceTimersByTime(6000);
  hear('save.requested', { dc: 15 });
  vi.advanceTimersByTime(1000);
  hear('effect.removed', { effect: 'held', statuses: ['concentrating'], sources: ['Item.bless'] });
  vi.advanceTimersByTime(6000);
  vi.useRealTimers();

  const cases = comparisons.differing();
  expect(cases.map(({ findings }) => findings.map(({ step }) => step))).toEqual([['cleared'], ['asked']]);
  expect(comparisons.of('card').map(({ step }) => step)).toEqual(['asked', 'cleared']);
  const [end] = cases;
  if (!end) throw new Error('Nothing differs');
  const report = reportOf({ ...end, versions: {} }, english);
  expect(report).toContain(
    'Target 1, Concentration: expected its effects to end with it · actually still Bless on Target 2',
  );
  expect(report).not.toMatch(/merric|bear/);
  Object.assign(game, { user: { isGM: false } });
  expect(comparisons.of('card')).toEqual([]);
});
