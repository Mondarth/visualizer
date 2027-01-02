import type { Observation } from '@mondarth/visualizer-api';
import { expect, test, vi } from 'vitest';

import { reportOf } from '@module/compare/differences';
import type { Judgement } from '@module/dnd5e/compare/compare';
import { Comparison5e } from '@module/dnd5e/compare/comparison';
import { english } from '../../../mocks/dnd5e';
import { installFoundryMocks } from '../../../mocks/foundry';
import { listen } from '../../../mocks/game-system';

const NONE = { types: [], bypasses: [] };
const CARE = { asks: true, endsOnFailure: false, endsOnDrop: false, clears: true };
const CONCENTRATION = {
  damageTypeName: String,
  careOf: () => CARE,
  remnantsOf: () => [{ target: 'Actor.bear', name: 'Bless' }],
};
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
  const comparison = new Comparison5e(
    {
      ...CONCENTRATION,
      defencesOf: () => defences,
      ruleOf: () => ({ kind: 'attack', onSave: 'none' }),
      judge: () => judgement,
    },
    uuid => uuid,
  );
  const hear = (event: Observation['event'], data: object, subject = 'Actor.merric'): void => {
    const targets = subject === 'Actor.merric' ? ['Actor.bear'] : [];
    const provenance = { origin: 'midi-qol' as const, ref: 'ChatMessage.card' };
    const common = { item: 'Item.halberd', activity: 'attack', ...data };
    comparison.hear({ event, subject, targets, card: 'card', certainty: 'recorded', provenance, data: common });
  };
  hear('roll.attack', { total: 15 });
  hear('roll.damage', { parts: [{ amount: 10, type: 'slashing', properties: [] }] });
  hear('damage.applied', { amount: 5, message: 'ChatMessage.card' }, 'Actor.bear');
  expect(comparison.of('card').map(({ result }) => result)).toEqual(['expected', 'explained']);

  comparison.start(listen);
  judgement = { applied: false, finished: false, targets: {} };
  (Hooks as unknown as ReturnType<typeof installFoundryMocks>['hooks']).run('updateChatMessage', { id: 'card' });
  expect(comparison.of('card').map(({ result }) => result)).toEqual(['expected', 'explained']);
});

test('two attacks from one card at the same moment are two cases', () => {
  installFoundryMocks();
  vi.useFakeTimers();
  const comparison = new Comparison5e(
    {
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
    },
    uuid => uuid,
  );
  const common = { subject: 'Actor.merric', targets: ['Actor.bear'], card: 'card', certainty: 'recorded' as const };
  const provenance = { origin: 'dnd5e' as const, ref: 'ChatMessage.roll' };
  const activity = { item: 'Item.halberd', activity: 'attack' };
  for (let attack = 0; attack < 2; attack++) {
    comparison.hear({ ...common, provenance, event: 'roll.attack', data: { ...activity, total: 3, hit: true } });
    comparison.hear({ ...common, provenance, event: 'roll.damage', data: { ...activity, parts: [] } });
  }
  vi.useRealTimers();
  expect(new Set(comparison.differing().map(({ id }) => id)).size).toBe(2);
});

test('Concentration is listed among the others by time, and a report names nobody', () => {
  installFoundryMocks();
  vi.useFakeTimers();
  const comparison = new Comparison5e(
    { ...CONCENTRATION, defencesOf: () => undefined, ruleOf: () => undefined },
    uuid => uuid,
  );
  const hear = (event: Observation['event'], data: Record<string, unknown>): void => {
    const provenance = { origin: 'foundry' as const, ref: 'deleteActiveEffect' };
    comparison.hear({ event, subject: 'Actor.merric', targets: [], certainty: 'recorded', provenance, data });
  };
  hear('concentration.damaged', { effects: ['held'], item: 'Item.bless', card: 'card', damage: { amount: 7 } });
  vi.advanceTimersByTime(6000);
  hear('save.requested', { dc: 15 });
  vi.advanceTimersByTime(1000);
  hear('effect.removed', { effect: 'held', statuses: ['concentrating'], sources: ['Item.bless'] });
  vi.advanceTimersByTime(6000);
  vi.useRealTimers();

  const cases = comparison.differing();
  expect(cases.map(({ findings }) => findings.map(({ step }) => step))).toEqual([['cleared'], ['asked']]);
  expect(comparison.of('card').map(({ step }) => step)).toEqual(['asked', 'cleared']);
  const [end] = cases;
  if (!end) throw new Error('Nothing differs');
  const report = reportOf({ ...end, system: 'dnd5e', versions: {} }, english, comparison);
  expect(report).toContain(
    'Target 1, Concentration: expected its effects to end with it · actually still Bless on Target 2',
  );
  expect(report).not.toMatch(/merric|bear/);
});

test('keeps only what belongs to the latest cards', () => {
  const { hooks } = installFoundryMocks();
  const judge = vi.fn((_card: string): Judgement => ({ applied: true, finished: true, targets: {} }));
  const readers = { ...CONCENTRATION, defencesOf: () => undefined, ruleOf: () => undefined, judge };
  const comparison = new Comparison5e(readers, String);
  comparison.start(listen);
  const common = {
    event: 'damage.applied' as const,
    subject: 'Actor.bear',
    targets: [],
    certainty: 'recorded' as const,
  };
  const provenance = { origin: 'dnd5e', ref: 'updateActor' } as const;
  for (let card = 0; card <= 51; card++) {
    comparison.hear({ ...common, provenance, card: `card${card}`, data: { message: 'ChatMessage.damage', amount: 1 } });
  }
  judge.mockClear();
  hooks.run('updateChatMessage', { id: 'card0' }, {});
  expect(judge).not.toHaveBeenCalled();
  hooks.run('updateChatMessage', { id: 'card51' }, {});
  expect(judge).toHaveBeenCalledExactlyOnceWith('card51');
});
