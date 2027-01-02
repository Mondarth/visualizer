import type { TurnReport } from '@mondarth/visualizer-api';
import { describe, expect, test, vi } from 'vitest';

import type { RecordStore } from '@module/live/ports';
import type { CombatRecord } from '@module/live/record';
import { applyReport, emptyRecord, sinceLatestTurn } from '@module/live/record';
import { Recorder } from '@module/live/recorder';
import { createUse } from '../../mocks/live';

const turn = (round: number, combatant: string, first = false): TurnReport => ({
  type: 'turn',
  turn: { round, combatant },
  first,
});
const use = (id: string, round: number, during: string, combatant = 'merric'): TurnReport => ({
  type: 'use',
  use: createUse({ id, combatant, turn: { round, combatant: during } }),
});
const record = (...reports: TurnReport[]): CombatRecord =>
  reports.reduce((before, report) => applyReport(before, report), emptyRecord());
const ids = (from: CombatRecord, combatant = 'merric'): string[] =>
  sinceLatestTurn(from, combatant).uses.map(({ id }) => id);

describe('the record of what is done outside combat', () => {
  const run = (actor: string): TurnReport => ({
    type: 'run',
    run: { actor, card: 'card', round: 0, activity: { item: 'item', id: 'use' }, run: { instances: [] } },
  });

  test('keeps what each actor did last, for so many actors', () => {
    const played = record(use('1', 0, ''), use('2', 0, '', 'bear'), use('3', 0, ''));
    expect(played.uses.map(({ id }) => id)).toEqual(['2', '3']);
    const actors = Array.from({ length: 30 }, (_, index) => `${index}`);
    const many = record(...actors.flatMap(actor => [use(actor, 0, '', actor), run(actor)]));
    expect(many.uses.map(({ id }) => id)).toEqual(actors.slice(10));
    expect(many.runs.map(({ actor }) => actor)).toEqual(actors.slice(10));
  });
});

describe('the runs of an actor', () => {
  const run = (card: string, lasting?: 'ongoing' | 'over', round = 1): TurnReport => ({
    type: 'run',
    run: {
      actor: 'merric',
      card,
      round,
      activity: { item: 'item', id: 'use' },
      run: { instances: [] },
      ...(lasting && { lasting }),
    },
  });
  const cards = ({ runs }: CombatRecord): string[] => runs.map(({ card }) => card);

  test('are the latest, and those that something lasts of', () => {
    expect(cards(record(run('1'), run('2', 'ongoing'), run('3'), run('4')))).toEqual(['2', '4']);
    // What ended is kept until the next, to be shown.
    const ended = record(run('1', 'ongoing'), run('2'), run('1', 'over'));
    expect(cards(ended)).toEqual(['1', '2']);
    expect(cards(applyReport(ended, run('3')))).toEqual(['3']);
  });

  test('are only so many', () => {
    const many = Array.from({ length: 30 }, (_, index) => run(`${index}`, 'ongoing'));
    expect(cards(record(...many))).toHaveLength(21);
    expect(cards(record(...many)).at(-1)).toBe('29');
  });

  test('outlast the rounds that are kept while something lasts of them', () => {
    const start = [turn(1, 'merric', true), run('1', 'ongoing'), run('2')];
    expect(cards(record(...start, turn(2, 'merric'), turn(3, 'merric')))).toEqual(['1']);
  });
});

describe('the record of a combat', () => {
  test("goes back to the start of a combatant's latest turn, and includes others' turns since", () => {
    const start = [turn(1, 'krusk', true), use('early', 1, 'krusk'), turn(1, 'merric'), use('own', 1, 'merric')];
    const played = record(...start, turn(1, 'bear'), use('off-turn', 1, 'bear'), use('bite', 1, 'bear', 'bear'));
    expect(ids(played)).toEqual(['own', 'off-turn']);
    expect(ids(played, 'bear')).toEqual(['bite']);
    expect(ids(applyReport(played, turn(2, 'merric')))).toEqual([]);
  });

  test('before the first turn, covers the combat so far, and says if the start of it was missed', () => {
    const missed = [turn(1, 'krusk'), use('reaction', 1, 'krusk')];
    expect(sinceLatestTurn(record(...missed), 'merric')).toMatchObject({ uses: [{ id: 'reaction' }], partial: true });
    const seen = record(turn(1, 'krusk', true), use('reaction', 1, 'krusk'));
    expect(sinceLatestTurn(seen, 'merric')).toMatchObject({ uses: [{ id: 'reaction' }], partial: false });
    expect(sinceLatestTurn(record(...missed), 'krusk').partial).toBe(false);
  });

  test('a later report on a use replaces the earlier one, and a retracted one is gone', () => {
    const once = record(turn(1, 'merric', true), use('a', 1, 'merric'), use('b', 1, 'merric'));
    const again = applyReport(once, { type: 'use', use: createUse({ id: 'a', name: 'Changed' }) });
    expect(again.uses.map(({ id, name }) => [id, name])).toEqual([
      ['a', 'Changed'],
      ['b', 'Something'],
    ]);
    expect(ids(applyReport(again, { type: 'retract', id: 'a' }))).toEqual(['b']);
  });

  test('going back a turn undoes what came after it', () => {
    const played = record(
      turn(1, 'merric', true),
      use('own', 1, 'merric'),
      turn(1, 'bear'),
      use('undone', 1, 'bear'),
      turn(1, 'merric'),
    );
    expect(ids(played)).toEqual(['own']);
    expect(played.turns).toEqual([{ round: 1, combatant: 'merric' }]);
    // A report that was on its way as the turn was undone comes too late.
    expect(applyReport(played, use('late', 1, 'bear'))).toEqual(played);
  });

  test('keeps two rounds, and starts afresh with a new combat', () => {
    const played = record(turn(1, 'merric', true), use('old', 1, 'merric'), turn(2, 'merric'), turn(3, 'merric'));
    expect(played.turns.map(({ round }) => round)).toEqual([2, 3]);
    expect(played.uses).toEqual([]);
    expect(applyReport(played, turn(1, 'krusk', true)).turns).toEqual([{ round: 1, combatant: 'krusk' }]);
  });

  test("what a source knows to be spent is replaced by its next report, and lasts until one's own turn", () => {
    const spending = (source: string, action: number): TurnReport => ({
      type: 'spending',
      spending: { source, combatant: 'merric', budgets: { action } },
    });
    const played = record(turn(1, 'merric', true), spending('one', 0), spending('two', 1), spending('one', 1));
    expect(played.spending.map(({ source, budgets }) => [source, budgets.action])).toEqual([
      ['two', 1],
      ['one', 1],
    ]);
    expect(applyReport(played, turn(1, 'bear')).spending).toHaveLength(2);
    expect(applyReport(played, turn(2, 'merric')).spending).toEqual([]);
  });
});

describe('Recorder', () => {
  const createStore = (): RecordStore & { records: Map<string, CombatRecord>; write: ReturnType<typeof vi.fn> } => {
    const records = new Map<string, CombatRecord>();
    return {
      records,
      read: combat => records.get(combat),
      write: vi.fn(async (combat: string, written: CombatRecord) => {
        await Promise.resolve();
        records.set(combat, written);
      }),
    };
  };

  test('loses nothing that arrives while it is writing', async () => {
    const store = createStore();
    const recorder = new Recorder(store);
    recorder.add('combat', turn(1, 'merric', true));
    recorder.add('combat', use('a', 1, 'merric'));
    recorder.add('combat', use('b', 1, 'merric'));
    recorder.add('other', turn(1, 'bear', true));
    await vi.waitFor(() => {
      expect(store.records.get('other')?.turns).toHaveLength(1);
    });
    expect(store.records.get('combat')?.uses.map(({ id }) => id)).toEqual(['a', 'b']);
    expect(store.write).toHaveBeenCalledTimes(3);
  });

  test('does not write what changes nothing, and carries on after a failure', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const store = createStore();
    const recorder = new Recorder(store);
    store.write.mockRejectedValueOnce(new Error('Offline'));
    recorder.add('combat', turn(1, 'merric', true));
    await vi.waitFor(() => {
      expect(error).toHaveBeenCalled();
    });
    recorder.add('combat', turn(1, 'merric', true));
    await vi.waitFor(() => {
      expect(store.records.size).toBe(1);
    });
    recorder.add('combat', { type: 'retract', id: 'unknown' });
    await Promise.resolve();
    expect(store.write).toHaveBeenCalledTimes(2);
  });
});

describe('what happens in a turn besides what is used', () => {
  const event = (id: string, round = 1, kind: 'disengage' | 'reach.left' = 'reach.left'): TurnReport => ({
    type: 'event',
    event: { id, event: kind, combatant: 'merric', turn: { round, combatant: 'merric' } },
  });
  const events = (from: CombatRecord): string[] => sinceLatestTurn(from, 'merric').events;

  test('is kept in order, and each thing once', () => {
    const played = record(turn(1, 'merric', true), event('a', 1, 'disengage'), event('a'), event('b'), event('a'));
    expect(events(played)).toEqual(['disengage', 'reach.left', 'reach.left']);
    expect(events(applyReport(played, turn(1, 'bear')))).toHaveLength(3);
    expect(sinceLatestTurn(played, 'bear').events).toEqual([]);
  });

  test('can be taken back', () => {
    const played = record(turn(1, 'merric', true), event('a', 1, 'disengage'), event('b'));
    expect(events(applyReport(played, { type: 'retract', id: 'b' }))).toEqual(['disengage']);
  });

  test('goes with its turn, and needs one that is known', () => {
    const played = record(turn(1, 'merric', true), event('a'), event('b', 7));
    expect(events(played)).toEqual(['reach.left']);
    const later = record(turn(1, 'merric', true), event('a'), turn(2, 'merric'));
    expect(events(later)).toEqual([]);
    expect(applyReport(later, turn(3, 'merric'))).not.toHaveProperty('events');
  });
});
