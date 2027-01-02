import type { Observation } from '@mondarth/visualizer-api';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import type { Care, ConcentrationEvidence, ConcentrationFinding } from '@module/dnd5e/compare/concentration';
import { compareConcentration, gatherConcentration, settle } from '@module/dnd5e/compare/concentration';
import { Concentrations } from '@module/dnd5e/compare/concentrations';
import type { DomainEvent } from '@module/dnd5e/definitions/vocabulary-5e';

const MERRIC = 'Actor.merric';
const HELD = 'Actor.merric.ActiveEffect.held';
const ALL: Care = { asks: true, endsOnFailure: true, endsOnDrop: true, clears: true };
const NONE: Care = { asks: false, endsOnFailure: false, endsOnDrop: false, clears: false };

const seen = (
  event: DomainEvent,
  data: Record<string, unknown> = {},
  more: Partial<Observation> = {},
): Observation => ({
  event,
  subject: MERRIC,
  targets: [],
  certainty: 'recorded',
  provenance: { origin: 'dnd5e', ref: 'updateActor' },
  data,
  ...more,
});
const damaged = (amount: number, more: object = {}): Observation =>
  seen('concentration.damaged', { effects: [HELD], item: 'Item.bless', card: 'card', damage: { amount, ...more } });
const asked = (dc: number): Observation => seen('save.requested', { dc });
const saved = (total: number, dc: number): Observation =>
  seen('roll.save', { kind: 'concentration', total, dc, success: total >= dc });
const removed = (ref = 'deleteActiveEffect', statuses = ['concentrating']): Observation =>
  seen(
    'effect.removed',
    { effect: HELD, statuses, sources: ['Item.bless'] },
    { provenance: { origin: 'foundry', ref } },
  );
const gather = (...events: Observation[]): readonly ConcentrationEvidence[] =>
  events.reduce<readonly ConcentrationEvidence[]>(gatherConcentration, []);
const BLESSED = [{ target: 'Actor.bear', name: 'Bless' }];

/**
 * Compare after events, and enough time for all that needs nobody.
 * @param events - The events
 * @param care - What is seen to
 * @param canResist - Whether whoever concentrates has Legendary Resistance
 * @returns What was found
 */
const found = (events: Observation[], care = ALL, canResist = false): ConcentrationFinding[] =>
  gather(...events).flatMap(evidence =>
    compareConcentration(
      settle(evidence, () => []),
      care,
      canResist,
    ),
  );

describe('a save to keep Concentration', () => {
  test.each<[number, object, number]>([
    [7, {}, 10],
    [23, {}, 11],
    [90, {}, 30],
    [90, { ruleset: '2014' }, 45],
  ])('after %i damage has the DC of the rules %o', (amount, more, dc) => {
    const expected = { step: 'asked', expected: dc, actual: dc, result: 'expected' };
    expect(found([damaged(amount, more), asked(dc)])).toMatchObject([expected]);
    expect(found([damaged(amount, more), asked(dc + 1)])).toMatchObject([
      { ...expected, actual: dc + 1, result: 'differs' },
    ]);
    // A save can be rolled without being asked for.
    expect(found([damaged(amount, more), saved(50, dc)])).toMatchObject([expected]);
  });

  test('cannot be compared by rules that nobody described', () => {
    expect(found([damaged(7, { ruleset: 'lost' }), asked(10)])).toEqual([]);
  });

  test('is missing once there was time to ask for it, if that is seen to', () => {
    const missing = { step: 'asked', expected: 10, result: 'differs' };
    expect(found([damaged(7)])).toMatchObject([missing]);
    expect(found([damaged(7)])[0]).not.toHaveProperty('actual');
    expect(found([damaged(7)], NONE)).toEqual([]);
    expect(found([damaged(7, { waived: true })])).toMatchObject([{ result: 'explained', reasons: ['waived'] }]);
    const [waiting] = gather(damaged(7));
    expect(waiting && compareConcentration(waiting, ALL, false)).toEqual([]);
  });

  test('is not needed at 0 Hit Points, or once Concentration ended', () => {
    expect(found([damaged(7, { dropped: true }), removed()])).toMatchObject([
      { step: 'ended', result: 'expected' },
      {},
    ]);
    expect(found([damaged(7), removed()]).map(({ step }) => step)).toEqual(['cleared']);
  });

  test('belongs to the damage that it is for', () => {
    const [first, second] = gather(damaged(7), damaged(30), asked(10), asked(15), saved(18, 15), saved(3, 10));
    expect(first).toMatchObject({ asked: { dc: 10 }, save: { total: 3 } });
    expect(second).toMatchObject({ asked: { dc: 15 }, save: { total: 18 } });
    expect(gather(damaged(7), saved(18, 12))[0]).toMatchObject({ save: { total: 18 } });
  });
});

describe('the end of Concentration', () => {
  test.each<[string, Observation[], string]>([
    ['a failed save', [damaged(7), asked(10), saved(3, 10)], 'failed'],
    ['no Hit Points left', [damaged(7, { dropped: true })], 'dropped'],
  ])('comes with %s', (_name, events, because) => {
    const ended = (all: Observation[], care?: Care, canResist?: boolean) =>
      found(all, care, canResist).find(({ step }) => step === 'ended');
    expect(ended([...events, removed()])).toMatchObject({ because, actual: true, result: 'expected' });
    expect(ended(events)).toMatchObject({ because, actual: false, result: 'differs' });
    // Somebody has to do it, and still can.
    expect(ended(events, NONE)).toBeUndefined();
    expect(ended(events, ALL, true)?.result).toBe(because === 'failed' ? 'unknown' : 'differs');
  });

  test('does not come with a save that succeeded', () => {
    expect(found([damaged(7), asked(10), saved(12, 10)]).map(({ step }) => step)).toEqual(['asked']);
  });

  test('takes with it what it sustained', () => {
    const [end] = gather(removed());
    expect(end).toEqual({ id: 1, actor: MERRIC, effects: [HELD], item: 'Item.bless' });
    if (!end) return;
    expect(compareConcentration(end, ALL, false)).toEqual([]);
    const left = settle(end, () => BLESSED);
    expect(settle(left, () => [])).toBe(left);
    expect(compareConcentration(left, ALL, false)).toMatchObject([
      { step: 'cleared', actual: BLESSED, result: 'differs' },
    ]);
    expect(compareConcentration(left, NONE, false)).toEqual([]);
    expect(
      compareConcentration(
        settle(end, () => []),
        NONE,
        false,
      ),
    ).toMatchObject([{ result: 'expected' }]);
  });

  test('is not told by another effect, or by turning it off alone', () => {
    const all = gather(damaged(7));
    expect(gatherConcentration(all, removed('deleteActiveEffect', ['prone']))).toBe(all);
    expect(gatherConcentration(all, seen('effect.removed'))).toBe(all);
    expect(gather(damaged(7), removed('updateActiveEffect'))).toMatchObject([{ ended: true }]);
    // The card is known from the damage before.
    expect(gather(damaged(7), removed())).toMatchObject([{ ended: true }, { card: 'card', effects: [HELD] }]);
    const { sources, ...data } = removed().data;
    expect(sources).toBeDefined();
    expect(gather({ ...removed(), data })[0]).not.toHaveProperty('item');
  });
});

test('other events, and saves for something else, show nothing of it', () => {
  const all = gather(damaged(7));
  for (const event of [
    seen('movement'),
    seen('roll.save', { kind: 'ability' }),
    { ...asked(10), subject: 'Actor.bear' },
  ]) {
    expect(gatherConcentration(all, event)).toBe(all);
  }
  expect(gather(...Array.from({ length: 60 }, () => damaged(1)))).toHaveLength(50);
});

describe('following Concentration', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const follow = (care = ALL) => {
    const changed = vi.fn();
    const notes = {
      careOf: () => care,
      remnantsOf: vi.fn(() => BLESSED),
      canResist: () => false,
      nameOf: (uuid: string) => uuid.split('.').at(-1) ?? '',
    };
    return { changed, notes, all: new Concentrations(notes, changed) };
  };

  test('waits before it calls something missing, and takes it back if it comes after all', () => {
    const { all, changed } = follow();
    all.hear(damaged(7));
    expect(all.differing()).toEqual([]);
    vi.advanceTimersByTime(6000);
    expect(all.differing()).toMatchObject([{ item: 'bless', source: 'merric', names: { [MERRIC]: 'merric' } }]);
    expect(all.of('card')).toMatchObject([{ step: 'asked', result: 'differs' }]);
    expect(all.of('other')).toEqual([]);
    all.hear(asked(10));
    expect(all.differing()).toEqual([]);
    const calls = changed.mock.calls.length;
    // From here on, it waits for the player, however long that takes.
    all.hear(seen('movement'));
    vi.advanceTimersByTime(60_000);
    expect(changed).toHaveBeenCalledTimes(calls);
    expect(all.differing()).toEqual([]);
  });

  test('lists each moment by itself, with the events that showed it and who still has what', () => {
    const { all } = follow();
    all.hear(damaged(7));
    all.hear(asked(12));
    all.hear(removed());
    vi.advanceTimersByTime(6000);
    const [check, end] = all.differing();
    expect(check?.events.map(({ event }) => event)).toEqual([
      'concentration.damaged',
      'save.requested',
      'effect.removed',
    ]);
    expect(end).toMatchObject({ names: { 'Actor.bear': 'bear' }, findings: [{ step: 'cleared' }] });
    expect(all.of('card').map(({ step }) => step)).toEqual(['asked', 'cleared']);
    expect(check?.id).not.toBe(end?.id);
  });

  test('forgets the oldest', () => {
    const { all, notes } = follow();
    all.hear(removed());
    for (let count = 0; count < 50; count++) all.hear(damaged(1));
    vi.advanceTimersByTime(6000);
    expect(notes.remnantsOf).not.toHaveBeenCalled();
    expect(all.differing()).toHaveLength(50);
  });

  test('names nothing that is not known', () => {
    const { all } = follow();
    all.hear(seen('concentration.damaged', { effects: [HELD], damage: { amount: 7 } }));
    vi.advanceTimersByTime(6000);
    expect(all.differing()).toMatchObject([{ item: '' }]);
  });
});
