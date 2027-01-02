import type { Announcement } from '@mondarth/visualizer-api';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { dnd5eCare, remnantsOf, watchConcentration } from '@module/dnd5e/concentration';
import { careOf, requestedDc } from '@module/dnd5e/midi-qol/concentration';
import { installFoundryMocks } from '../../mocks/foundry';
import { listen } from '../../mocks/game-system';
import { createActorEffect, createMessage } from '../../mocks/live';

type Handler = (...args: unknown[]) => void;
let handlers: Map<string, Handler>;
let settings: Record<string, unknown>;
const announce = vi.fn<(announcement: Announcement) => void>();

const HELD = createActorEffect({
  id: 'held',
  uuid: 'Actor.merric.ActiveEffect.held',
  active: true,
  statuses: new Set(['concentrating']),
  origin: 'Item.bless',
});

beforeEach(() => {
  installFoundryMocks();
  handlers = new Map();
  settings = { rulesVersion: 'modern', disableConcentration: false };
  vi.stubGlobal('Hooks', { on: (hook: string, handler: Handler) => handlers.set(hook, handler) });
  Object.assign(game, {
    settings: { get: (_scope: string, key: string) => settings[key] },
    messages: { contents: [createMessage({}, { concentration: 'held' }), createMessage({ id: 'later' })] },
  });
  announce.mockClear();
  watchConcentration(announce, listen);
});

/**
 * Change an actor's Hit Points.
 * @param before - What they were
 * @param now - What they are
 * @param options - What else goes with the update
 * @param effects - The actor's effects
 */
function change(before: object | undefined, now: object, options: object = {}, effects: unknown[] = [HELD]): void {
  const hp = { value: 20, temp: 0, effectiveMax: 40 };
  const actor = { uuid: 'Actor.merric', effects, system: { attributes: { hp: { ...hp, ...now } } } };
  const { dnd5e, ...others } = options as { dnd5e?: object };
  const all = { ...others, ...(before && { dnd5e: { hp: { ...hp, ...before }, ...dnd5e } }) };
  handlers.get('updateActor')?.(actor, { system: { attributes: { hp: now } } }, all);
}

describe('damage to whoever concentrates', () => {
  test('is announced with what was concentrated on, and the card of it', () => {
    change({ value: 20 }, { value: 13 });
    expect(announce).toHaveBeenCalledExactlyOnceWith({
      event: 'concentration.damaged',
      subject: 'Actor.merric',
      targets: [],
      certainty: 'recorded',
      ref: 'updateActor',
      data: { effects: ['Actor.merric.ActiveEffect.held'], item: 'Item.bless', card: 'card', damage: { amount: 7 } },
    });
  });

  test.each<[string, object, object, object, object]>([
    ['counts temporary Hit Points', { temp: 5 }, { value: 18, temp: 0 }, {}, { amount: 7 }],
    ['counts those that went alone', { value: 40, temp: 5 }, { value: 40, temp: 0 }, {}, { amount: 5 }],
    ['tells that none are left', {}, { value: 0 }, {}, { amount: 20, dropped: true }],
    [
      'tells that no save is needed',
      {},
      { value: 13 },
      { dnd5e: { concentrationCheck: false } },
      { amount: 7, waived: true },
    ],
  ])('%s', (_name, before, now, options, damage) => {
    change(before, now, options);
    expect(announce.mock.calls[0]?.[0].data).toMatchObject({ damage });
    expect(announce.mock.calls[0]?.[0].data['damage']).toEqual(damage);
  });

  test('tells which rules apply, and leaves out a card and an item that are gone', () => {
    settings['rulesVersion'] = 'legacy';
    Object.assign(game, { messages: { contents: [] } });
    change({}, { value: 13 }, {}, [{ ...(HELD as object), origin: null }]);
    expect(announce.mock.calls[0]?.[0].data).toEqual({
      effects: ['Actor.merric.ActiveEffect.held'],
      damage: { amount: 7, ruleset: '2014' },
    });
  });

  test('is not healing, a rest, what was above the maximum, or damage to anybody else', () => {
    change({}, { value: 25 });
    change({}, { value: 13 }, { isRest: true });
    change({}, { value: 13 }, { isAdvancement: true });
    change({ value: 60 }, { value: 50 });
    change(undefined, { value: 13 });
    change({}, { value: 13 }, {}, []);
    change({}, { value: 13 }, {}, [{ ...(HELD as object), active: false }]);
    handlers.get('updateActor')?.({}, { name: 'Other' }, {});
    expect(announce).not.toHaveBeenCalled();
  });
});

test('a save that dnd5e asks for is announced with its DC', () => {
  const ask = (type: string, button: object): void => {
    handlers.get('createChatMessage')?.(createMessage({ type, uuid: 'ChatMessage.ask' }, { buttons: [button] }));
  };
  ask('prompt', { type: 'concentration', dc: 12 });
  ask('prompt', { type: 'concentration', dc: null });
  ask('prompt', { type: 'endConcentration' });
  ask('usage', { type: 'concentration', dc: 12 });
  expect(announce.mock.calls.map(([{ event, ref, data }]) => [event, ref, data])).toEqual([
    ['save.requested', 'ChatMessage.ask', { dc: 12 }],
    ['save.requested', 'ChatMessage.ask', {}],
  ]);
});

test('what is left of Concentration is found on every actor and on the tokens in view', () => {
  const effect = (name: string | undefined, more: object): object =>
    createActorEffect({ ...(name && { name }), ...more });
  const bear = {
    uuid: 'Actor.bear',
    effects: [effect('Bless', { origin: 'held' }), effect('Rage', { origin: 'other' })],
  };
  const wolf = { uuid: 'Token.wolf', effects: [effect(undefined, { system: { origin: { effect: 'held' } } })] };
  Object.assign(game, { actors: [bear], combat: { scene: { tokens: [{ actor: bear }, { actor: null }] } } });
  vi.stubGlobal('canvas', { scene: { tokens: [{ actor: wolf }] } });
  expect(remnantsOf(['held'])).toEqual([
    { target: 'Actor.bear', name: 'Bless' },
    { target: 'Token.wolf', name: '' },
  ]);
  vi.stubGlobal('canvas', {});
  Object.assign(game, { actors: undefined, combat: null });
  expect(remnantsOf(['held'])).toEqual([]);
});

describe('what is seen to', () => {
  const midi = (more: object): void => {
    vi.stubGlobal('MidiQOL', { configSettings: () => more });
  };

  test('is asking and clearing away with dnd5e alone', () => {
    vi.stubGlobal('MidiQOL', undefined);
    const care = { asks: true, endsOnFailure: false, endsOnDrop: false, clears: true };
    expect(careOf()).toEqual(care);
    settings['disableConcentration'] = true;
    expect(dnd5eCare()).toEqual({ ...care, asks: false });
  });

  test.each([
    ['chat', true, { asks: true, endsOnFailure: true, endsOnDrop: true }],
    ['chatOnly', false, { asks: true, endsOnFailure: false, endsOnDrop: false }],
    ['item', true, { asks: false, endsOnFailure: false, endsOnDrop: true }],
    ['none', true, { asks: false, endsOnFailure: false, endsOnDrop: true }],
  ])('goes by midi-qol’s settings: %s', (doConcentrationCheck, removeConcentration, care) => {
    midi({ doConcentrationCheck, removeConcentration });
    expect(careOf()).toEqual({ ...care, clears: true });
  });

  test('is nothing that midi-qol does not say', () => {
    midi({});
    expect(careOf()).toEqual({ asks: false, endsOnFailure: false, endsOnDrop: false, clears: true });
  });

  test('includes midi-qol’s own requests', () => {
    expect(requestedDc('<div data-action="concentration" data-dc="14" data-type="midi-concentration">')).toBe(14);
    expect(requestedDc('<div data-dc="14">')).toBeUndefined();
  });
});
