import { beforeEach, describe, expect, test, vi } from 'vitest';

import type { Dnd5eMessage } from '@module/dnd5e/types';
import { startCatalogue } from '@module/events/catalogue';
import { availablePlaySources } from '@module/events/sources';
import type { Observation } from '@module/model/runtime';
import { installFoundryMocks } from '../../mocks/foundry';
import { BEAR, createMessage } from '../../mocks/live';

const MERRIC = { id: 'merric', actor: { uuid: 'Actor.merric' } };
const BEAR_TURN = { id: 'bear', actor: { uuid: 'Actor.bear' } };

/**
 * Set up a client that watches play.
 * @param world - Whether midi-qol is active, and whether a combat is under way
 * @param world.midi - Whether midi-qol is active
 * @param world.started - Whether the combat has started
 * @returns What tests need
 */
function watch({ midi = false, started = true } = {}) {
  const mocks = installFoundryMocks({ modules: { 'midi-qol': { active: midi } } });
  const combat = { id: 'combat', started, round: 1, combatant: MERRIC, turns: [MERRIC, BEAR_TURN] };
  Object.assign(mocks.game, { combat, combats: [combat] });
  vi.stubGlobal('fromUuidSync', (uuid: string) =>
    uuid === 'Actor.merric.Item.fireball' ? { actor: { uuid: 'Actor.merric' } } : null,
  );
  const heard: Observation[] = [];
  startCatalogue(availablePlaySources(), observation => heard.push(observation));
  return {
    ...mocks,
    combat,
    heard,
    events: () => heard.map(({ event, subject }) => `${event} ${subject}`),
    turnTo: (round: number, combatant: typeof MERRIC, hook: 'updateCombat' | 'combatTurnChange' = 'updateCombat') => {
      Object.assign(combat, { round, combatant });
      mocks.hooks.run(hook, combat);
    },
  };
}

let world: ReturnType<typeof watch>;

beforeEach(() => {
  world = watch();
});

describe('turns', () => {
  test('end and start once, although two hooks tell of them', () => {
    world.turnTo(1, BEAR_TURN);
    world.turnTo(1, BEAR_TURN, 'combatTurnChange');

    expect(world.events()).toEqual(['turn.end Actor.merric', 'turn.start Actor.bear']);
    expect(world.heard.map(({ moment }) => moment?.combatant)).toEqual(['merric', 'bear']);
  });

  test('start with the combat', () => {
    world = watch({ started: false });
    world.combat.started = true;
    world.turnTo(1, MERRIC);

    expect(world.events()).toEqual(['turn.start Actor.merric']);
  });

  test('neither end nor start as the GM goes back', () => {
    world.turnTo(2, MERRIC);
    world.heard.length = 0;
    world.turnTo(1, BEAR_TURN);
    world.turnTo(1, MERRIC);

    expect(world.events()).toEqual([]);
  });

  test('start in the next combat too, whether or not the one before was deleted', () => {
    world.turnTo(3, BEAR_TURN);
    world.heard.length = 0;
    world.hooks.run('updateCombat', { ...world.combat, id: 'next', round: 1, combatant: MERRIC });
    world.hooks.run('deleteCombat', world.combat);
    world.turnTo(1, MERRIC);

    expect(world.events()).toEqual(['turn.start Actor.merric', 'turn.start Actor.merric']);
    expect(world.heard.map(({ moment }) => moment?.combat)).toEqual(['next', 'combat']);
  });

  test('are passed over for a combatant without an actor', () => {
    world.turnTo(1, { id: 'bear' } as never);

    expect(world.events()).toEqual(['turn.end Actor.merric']);
  });
});

describe('effects', () => {
  const effect = (changes: object = {}, parent: object = {}): object => ({
    uuid: 'effect',
    name: 'Held',
    active: true,
    statuses: new Set(['paralyzed']),
    duration: {},
    parent: { documentName: 'Actor', uuid: 'Actor.bear', effects: [], ...parent },
    ...changes,
  });

  test('bring conditions', () => {
    world.hooks.run('createActiveEffect', effect());

    expect(world.events()).toEqual(['effect.applied Actor.bear', 'status.gained Actor.bear']);
    expect(world.heard[1]?.data).toMatchObject({ status: 'paralyzed', name: 'Held' });
  });

  test('do not bring a condition that is there already', () => {
    world.hooks.run('createActiveEffect', effect({}, { effects: [effect({ uuid: 'earlier' })] }));

    expect(world.events()).toEqual(['effect.applied Actor.bear']);
  });

  test('show Concentration as such', () => {
    world.hooks.run('createActiveEffect', effect({ statuses: new Set(['concentrating']) }));

    expect(world.events()).toEqual(['effect.applied Actor.bear', 'concentration.start Actor.bear']);
  });

  test.each([
    ['is turned off', { disabled: true }, ['effect.removed Actor.bear']],
    ['is turned on', { disabled: false }, ['effect.applied Actor.bear', 'status.gained Actor.bear']],
    ['expires', { duration: { expired: true } }, ['duration.expired Actor.bear']],
    ['is renamed', { name: 'Other' }, []],
  ])('say when one %s', (_name, change, events) => {
    world.hooks.run('updateActiveEffect', effect(), change);

    expect(world.events()).toEqual(events);
  });

  test.each([
    ['is deleted', { remaining: 3 }, ['effect.removed Actor.bear']],
    ['without a duration is deleted', { remaining: null }, ['effect.removed Actor.bear']],
    ['is deleted as it expires', { remaining: 0 }, ['duration.expired Actor.bear', 'effect.removed Actor.bear']],
    ['is deleted long after it expired', { remaining: 0, expired: true }, ['effect.removed Actor.bear']],
  ])('say when one %s', (_name, duration, events) => {
    world.hooks.run('deleteActiveEffect', effect({ duration }));

    expect(world.events()).toEqual(events);
  });

  test('do not count while inactive, or on an item', () => {
    world.hooks.run('createActiveEffect', effect({ active: false }));
    world.hooks.run('createActiveEffect', effect({}, { documentName: 'Item' }));

    expect(world.events()).toEqual([]);
  });
});

describe('movement', () => {
  test.each([
    ['is told', { actor: { uuid: 'Actor.bear' } }, 10, ['movement Actor.bear']],
    ['of no distance is not', { actor: { uuid: 'Actor.bear' } }, 0, []],
    ['of a token without an actor is not', { actor: null }, 10, []],
  ])('%s', (_name, token, distance, events) => {
    world.hooks.run('moveToken', token, { passed: { distance } });

    expect(world.events()).toEqual(events);
  });
});

describe('dnd5e', () => {
  const say = (message: Partial<Dnd5eMessage>, system: object = {}): void => {
    world.hooks.run('createChatMessage', createMessage(message, system));
  };

  test('shows an activity by its card', () => {
    say({});

    expect(world.heard).toEqual([
      {
        event: 'activity.use',
        subject: 'Actor.merric',
        targets: [BEAR.actor],
        card: 'card',
        certainty: 'recorded',
        provenance: { origin: 'dnd5e', ref: 'ChatMessage.card' },
        moment: { combat: 'combat', round: 1, combatant: 'merric' },
        data: { item: 'Actor.merric.Item.halberd', activity: 'attack', activation: 'action' },
      },
    ]);
  });

  test('says nothing of the turn outside combat', () => {
    world = watch({ started: false });
    say({});

    expect(world.heard[0]).not.toHaveProperty('moment');
  });

  test('ties an attack roll to its card, and says whether it hit', () => {
    say({ id: 'roll', type: 'attack', rolls: [{ total: 21, isCritical: false }] }, { origin: { id: 'card' } });

    expect(world.heard[0]).toMatchObject({
      event: 'roll.attack',
      card: 'card',
      data: { total: 21, hit: true, critical: false },
    });
  });

  test('tells whether a save succeeded', () => {
    const rolls = [{ total: 20, isSuccess: true, options: { target: 13 } }];
    say(
      { type: 'save', rolls, getAssociatedActor: () => ({ uuid: 'Actor.bear' }) },
      { ability: 'con', origin: { id: 'card' }, targets: undefined },
    );

    expect(world.heard[0]).toMatchObject({
      event: 'roll.save',
      subject: 'Actor.bear',
      targets: [],
      data: { total: 20, ability: 'con', dc: 13, success: true },
    });
  });

  test('does not judge a save without a DC', () => {
    say({ type: 'save', rolls: [{ total: 20, isSuccess: false }] }, { ability: 'con' });

    expect(world.heard[0]?.data).not.toHaveProperty('success');
  });

  test('passes over other messages, and those of nobody', () => {
    say({ type: 'base' });
    say({ getAssociatedActor: () => null });

    expect(world.events()).toEqual([]);
  });

  test('tells how much damage was taken', () => {
    world.hooks.run('dnd5e.damageActor', { uuid: 'Actor.bear' }, { hp: -4, temp: -3, total: -7 }, {}, 'gm');
    world.hooks.run('dnd5e.damageActor', { uuid: null }, { hp: -4, temp: 0, total: -4 }, {}, 'gm');

    expect(world.heard).toMatchObject([{ event: 'damage.taken', subject: 'Actor.bear', data: { amount: 7 } }]);
  });

  test('tells whose area was placed', () => {
    world.hooks.run('createRegion', { flags: { dnd5e: { item: 'Actor.merric.Item.fireball' } } });
    world.hooks.run('createRegion', { flags: { dnd5e: { item: 'Actor.merric.Item.deleted' } } });
    world.hooks.run('createRegion', { flags: {} });

    expect(world.events()).toEqual(['area.placed Actor.merric']);
  });
});

describe('midi-qol', () => {
  const update = (midi: object | undefined, news: object = { attackRollCount: 1 }): void => {
    const message = createMessage({ rolls: [{ total: 21 }] }, { midi });
    world.hooks.run('updateChatMessage', message, { system: { midi: news } });
  };
  const records = (...hits: (boolean | undefined)[]): object => ({
    scene: Object.fromEntries(hits.map((hit, index) => [`token${String(index)}`, { hit }])),
  });

  beforeEach(() => {
    world = watch({ midi: true });
  });

  test('shows an attack roll on the card', () => {
    update({ records: records(true), state: { isCritical: true } });

    expect(world.heard).toMatchObject([
      { event: 'roll.attack', card: 'card', provenance: { origin: 'midi-qol' }, data: { total: 21, hit: true } },
    ]);
    expect(world.heard[0]?.data).toMatchObject({ critical: true });
  });

  test.each([
    ['all are missed', [false, false], false],
    ['only some are hit', [true, false], undefined],
    ['it did not check', [undefined], undefined],
    ['there is no target', [], undefined],
  ])('says whether it hit, if %s', (_name, hits, hit) => {
    update({ records: records(...hits) });

    expect(world.heard[0]?.data.hit).toBe(hit);
  });

  test('says nothing at its other changes', () => {
    update({}, { damageRollCount: 1 });
    world.hooks.run('updateChatMessage', createMessage(), { content: '' });

    expect(world.events()).toEqual([]);
  });

  test('is not listened to while it is not active', () => {
    world = watch();
    update({ records: records(true) });

    expect(world.events()).toEqual([]);
  });
});
