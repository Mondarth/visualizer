import { expect, test, vi } from 'vitest';

import { Comparisons } from '@module/compare/comparisons';
import type { Announce } from '@module/events/catalogue';
import type { Sink } from '@module/live/ports';
import { emptyRecord } from '@module/live/record';
import { startLive } from '@module/live/start';
import { Watcher } from '@module/live/watcher';
import { installFoundryMocks } from '../../mocks/foundry';
import { describeThreeActions } from '../../mocks/three-actions';

vi.mock('@module/live/watcher', { spy: true });

test('what was stopped has nothing to say any more, even if it was on its way', () => {
  const { game } = installFoundryMocks();
  Object.assign(game, { combat: { id: 'combat', started: true, turns: [] }, combats: [] });
  const send = vi.fn();
  const comparisons = new Comparisons(() => undefined);
  const hear = vi.spyOn(comparisons, 'hear');
  const sinks: Sink[] = [];
  const announced: Announce[] = [];
  const follow = startLive({
    channel: { send, receive: vi.fn() },
    store: { read: emptyRecord, write: () => Promise.resolve() },
    comparisons,
  });
  const describe = (): Parameters<typeof follow>[0] => ({
    ...describeThreeActions(),
    sources: [{ id: 'own', start: sink => sinks.push(sink) }],
    events: [{ id: 'own', start: announce => announced.push(announce) }],
  });
  const say = (index: number): void => {
    sinks[index]?.report({ type: 'retract', id: 'card' });
    announced[index]?.({
      event: 'movement',
      subject: 'Actor.merric',
      targets: [],
      certainty: 'recorded',
      ref: 'own',
      data: {},
    });
  };

  follow(describe());
  say(0);
  expect([send, hear].map(({ mock }) => mock.calls.length)).toEqual([1, 1]);
  follow(describe());
  say(0);
  expect([send, hear].map(({ mock }) => mock.calls.length)).toEqual([1, 1]);
  say(1);
  expect([send, hear].map(({ mock }) => mock.calls.length)).toEqual([2, 2]);
});

test('what waits for its last turn is left to the game system that is loaded now', () => {
  const { game } = installFoundryMocks();
  Object.assign(game, { combats: [] });
  vi.mocked(Watcher).mockClear();
  const follow = startLive({
    channel: { send: vi.fn(), receive: vi.fn() },
    store: { read: emptyRecord, write: () => Promise.resolve() },
    comparisons: new Comparisons(() => undefined),
  });
  const castings = vi.mocked(Watcher).mock.calls[0]?.[2];
  castings?.complete('Actor.merric', 'effect');
  castings?.end('Actor.merric', 'effect');

  const own = { complete: vi.fn(), end: vi.fn() };
  const start = vi.fn();
  follow({ ...describeThreeActions(), castings: own, start });
  expect(start).toHaveBeenCalledOnce();
  castings?.complete('Actor.merric', 'effect');
  castings?.end('Actor.bear', 'other');
  expect(own.complete).toHaveBeenCalledExactlyOnceWith('Actor.merric', 'effect');
  expect(own.end).toHaveBeenCalledExactlyOnceWith('Actor.bear', 'other');
});
