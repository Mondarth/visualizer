import type { Observation, PlaySource } from '@mondarth/visualizer-api';
import { blocksOf } from '@mondarth/visualizer-api';
import { beforeEach, describe, expect, test, vi } from 'vitest';

import type { Dnd5eMessage } from '@dnd5e/types';
import { startCatalogue } from '@module/events/catalogue';
import { createFoundryEvents } from '@module/events/foundry-events';
import { installFoundryMocks } from '../../mocks/foundry';
import { describeSystem, listen } from '../../mocks/game-system';
import { threeActions } from '../../mocks/three-actions';
import { BEAR, createMessage, FakeDamageRoll, FakeRoll } from '../../mocks/live';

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
  Object.assign(mocks.config, { Dice: { DamageRoll: FakeDamageRoll } });
  vi.stubGlobal('fromUuidSync', (uuid: string) =>
    uuid === 'Actor.merric.Item.fireball' ? { actor: { uuid: 'Actor.merric' } } : null,
  );
  const heard: Observation[] = [];
  const { editions, events } = describeSystem();
  const named = blocksOf(editions).flatMap(({ vocabulary }) => vocabulary.events);
  startCatalogue([createFoundryEvents(named), ...events], observation => heard.push(observation), listen, named);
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

  test('say where they come from, whichever way that is stored', () => {
    for (const from of [
      { system: { origin: { effect: 'Item.a' } } },
      { origin: 'Item.a' },
      { _stats: { duplicateSource: 'Item.a' } },
      { _stats: { compendiumSource: 'Item.a' } },
    ]) {
      world.hooks.run('deleteActiveEffect', effect(from));
    }

    expect(world.heard.map(({ data }) => data['sources'])).toEqual([['Item.a'], ['Item.a'], ['Item.a'], ['Item.a']]);
  });

  test('say which message they were applied from', () => {
    world.hooks.run('createActiveEffect', effect({ system: { origin: { message: 'ChatMessage.a' } } }));

    expect(world.heard[0]?.data['message']).toBe('ChatMessage.a');
  });

  test('show Concentration as such', () => {
    world.hooks.run('createActiveEffect', effect({ statuses: new Set(['concentrating']) }));

    expect(world.events()).toEqual(['effect.applied Actor.bear', 'concentration.start Actor.bear']);
  });

  test.each([
    ['is turned off', { disabled: true }, ['effect.removed Actor.bear']],
    ['is turned on', { disabled: false }, ['effect.applied Actor.bear', 'status.gained Actor.bear']],
    ['expires', { duration: { expired: true } }, ['duration.expired Actor.bear']],
    ['is applied again', { system: { origin: { message: 'ChatMessage.a' } } }, ['effect.applied Actor.bear']],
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
        data: { item: 'Actor.merric.Item.halberd', activity: 'attack', activation: 'action', cost: 'action' },
      },
    ]);
  });

  test('keeps to the card of an activity that another one led to', () => {
    // CPR uses an activity for each dart of Magic Missile, and each names the card before it.
    say({ id: 'dart' }, { origin: { id: 'card' } });

    expect(world.heard[0]).toMatchObject({ event: 'activity.use', card: 'dart' });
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

  test('tells how many Hit Points were regained', () => {
    world.hooks.run('dnd5e.healActor', { uuid: 'Actor.bear' }, { hp: 5, temp: 0, total: 5 }, {}, 'gm');

    expect(world.heard).toMatchObject([{ event: 'healing.received', subject: 'Actor.bear', data: { amount: 5 } }]);
  });

  test('tells what damage was rolled, by its parts', () => {
    const rolls = [
      new FakeDamageRoll(9, { type: 'slashing', properties: ['mgc'] }),
      new FakeDamageRoll(-2),
      new FakeDamageRoll(undefined, { type: 'fire' }),
    ];
    say({ id: 'roll', type: 'damage', rolls }, { origin: { id: 'card' } });

    expect(world.heard).toMatchObject([{ event: 'roll.damage', card: 'card', targets: [BEAR.actor] }]);
    expect(world.heard[0]?.data['parts']).toEqual([
      { amount: 9, type: 'slashing', properties: ['mgc'] },
      { amount: 0, properties: [] },
    ]);
  });

  test('tells what healing was rolled, and the most that it could have been', () => {
    vi.stubGlobal('Roll', FakeRoll);
    const rolls = [
      new FakeDamageRoll(7, { type: 'healing' }, '2d4 + 2'),
      new FakeDamageRoll(3, { type: 'temphp' }, '1d4'),
      new FakeDamageRoll(4, { type: 'healing' }, 'odd'),
    ];
    say({ id: 'roll', type: 'healing', rolls }, { origin: { id: 'card' } });

    expect(world.heard).toMatchObject([{ event: 'roll.damage', card: 'card' }]);
    expect(world.heard[0]?.data['parts']).toEqual([
      { amount: 7, type: 'healing', properties: [], most: 10 },
      { amount: 3, type: 'temphp', properties: [] },
      { amount: 4, type: 'healing', properties: [] },
    ]);
  });

  test('says which messages not everybody may see', () => {
    say({});
    say({ whisper: ['gm'] });
    say({ blind: true });

    expect(world.heard.map(({ hidden }) => hidden)).toEqual([undefined, true, true]);
  });

  test('tells whose area was placed', () => {
    world.hooks.run('createRegion', { flags: { dnd5e: { item: 'Actor.merric.Item.fireball' } } });
    world.hooks.run('createRegion', { flags: { dnd5e: { item: 'Actor.merric.Item.deleted' } } });
    world.hooks.run('createRegion', { flags: {} });

    expect(world.events()).toEqual(['area.placed Actor.merric']);
  });
});

describe('applying damage', () => {
  const bear = { uuid: 'Actor.bear', system: { attributes: { hp: { max: 9, effectiveMax: 9 } } } };
  const updates = { 'system.attributes.hp.value': 3, 'system.attributes.hp.temp': 0 };
  const message = createMessage({ uuid: 'ChatMessage.roll' }, { origin: { id: 'card' } });

  /**
   * Change the Hit Points of the bear.
   * @param hp - The change
   * @returns The options, which reach every client
   */
  const change = (hp: object): object => {
    const options = {};
    world.hooks.run('preUpdateActor', bear, { system: { attributes: { hp } } }, options, 'gm');
    return options;
  };

  test('tells every client which message the damage came from', () => {
    world.hooks.run('dnd5e.preApplyDamage', bear, 7, updates, { originatingMessage: message });
    const options = change({ value: 3 });
    world.hooks.run('updateActor', bear, {}, options, 'gm');

    expect(world.heard).toMatchObject([
      {
        event: 'damage.applied',
        subject: 'Actor.bear',
        card: 'card',
        data: { message: 'ChatMessage.roll', amount: 7 },
      },
    ]);
    // It is said once, also if the same Hit Points are set again.
    expect(change({ value: 3 })).toEqual({});
  });

  test('says whether it leaves somebody with all Hit Points', () => {
    const healed = { 'system.attributes.hp.value': 9, 'system.attributes.hp.temp': 0 };
    world.hooks.run('dnd5e.preApplyDamage', bear, -7, healed, { originatingMessage: message });
    world.hooks.run('updateActor', bear, {}, change({ value: 9 }), 'gm');
    expect(world.heard).toMatchObject([{ event: 'damage.applied', data: { amount: -7, full: true } }]);
  });

  test('is not mixed up with other changes', () => {
    world.hooks.run('dnd5e.preApplyDamage', bear, 7, updates, { originatingMessage: message });
    world.hooks.run('preUpdateActor', bear, { name: 'Bear' }, {}, 'gm');

    expect(change({ value: 9 })).toEqual({});
    expect(change({ value: 3 })).not.toEqual({});
  });

  test('is forgotten if it changes nothing, or comes from no message', () => {
    world.hooks.run('dnd5e.preApplyDamage', bear, 7, updates, { originatingMessage: message });
    world.hooks.run('dnd5e.applyDamage', bear, 7, {});
    expect(change({ value: 3 })).toEqual({});

    world.hooks.run('dnd5e.preApplyDamage', bear, 7, updates, {});
    const options = change({ value: 3 });
    world.hooks.run('updateActor', bear, {}, options, 'gm');
    expect(world.events()).toEqual([]);
  });
});

describe('choosing targets', () => {
  const area = { target: { prompt: true, template: { type: 'cone' } } };
  const card = (): { setFlag: ReturnType<typeof vi.fn> } =>
    Object.assign(new (ChatMessage as unknown as new () => object)(), { setFlag: vi.fn(() => Promise.resolve()) });

  beforeEach(() => {
    vi.stubGlobal('ChatMessage', vi.fn());
  });

  test.each([
    ['none was placed', area, [], true],
    ['placing it was cancelled', area, [null], true],
    ['one was placed', area, [{}], false],
    ['it has no area', { target: { prompt: true, template: {} } }, null, false],
    ['its area is not asked for', { target: { prompt: false, template: { type: 'cone' } } }, [], false],
  ])('the card of an activity is marked only if an area is left out: %s', (_case, activity, templates, marked) => {
    const message = card();
    world.hooks.run('dnd5e.postUseActivity', activity, {}, { message, templates });

    expect(message.setFlag.mock.calls).toEqual(marked ? [['mondarth-visualizer-dnd5e', 'areaSkipped', true]] : []);
  });

  test('without a card there is nothing to mark, and a failure is logged', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    world.hooks.run('dnd5e.postUseActivity', area, {}, { message: {}, templates: [] });
    const message = card();
    message.setFlag.mockRejectedValue(new Error('Gone'));
    world.hooks.run('dnd5e.postUseActivity', area, {}, { message, templates: [] });

    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledOnce();
    });
  });

  test('every client learns from the mark that no area is placed', () => {
    const flags = { 'mondarth-visualizer-dnd5e': { areaSkipped: true } };
    world.hooks.run('updateChatMessage', createMessage(), { flags });
    world.hooks.run('updateChatMessage', createMessage({ getAssociatedActor: () => null }), { flags });

    expect(world.heard).toMatchObject([{ event: 'area.skipped', subject: 'Actor.merric', card: 'card' }]);
  });

  test('says once whom a user chose for their latest card', async () => {
    const targets = [BEAR.actor, 'Actor.wolf', 'Actor.wolf'].map(uuid => ({ actor: { uuid } }));
    const user = { id: 'player', targets: new Set([...targets, { actor: null }]) };
    const choose = async (who: object): Promise<void> => {
      world.hooks.run('targetToken', who, {}, true);
      world.hooks.run('targetToken', who, {}, true);
      await new Promise(resolve => setTimeout(resolve, 80));
    };
    await choose(user);
    world.hooks.run('createChatMessage', createMessage(), {}, 'player');
    world.hooks.run('createChatMessage', createMessage({ id: 'other', type: 'base' }), {}, 'player');
    world.heard.length = 0;
    await choose({ id: null, targets: user.targets });
    await choose({ id: 'player', targets: new Set() });
    await choose(user);

    expect(world.heard).toMatchObject([{ event: 'targets.chosen', card: 'card', targets: [BEAR.actor, 'Actor.wolf'] }]);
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

  test('says if the attacker changes what counts against the damage', () => {
    const rolls = [new FakeDamageRoll(9, { type: 'fire' })];
    for (const damageRules of [
      { ignore: { dr: ['fire'] } },
      { downgrade: ['fire'] },
      { ignore: { dr: [], di: undefined } },
    ]) {
      const message = createMessage({ rolls }, { midi: { state: { damageRules } } });
      world.hooks.run('updateChatMessage', message, { rolls: [] });
    }
    expect(world.heard.map(({ data }) => data['special'])).toEqual([true, true, undefined]);
  });

  test('shows damage on the card, each time it changes, and what depends on something else', () => {
    const rolls = [
      { total: 21 },
      new FakeDamageRoll(9, { type: 'slashing' }),
      new FakeDamageRoll(4, { type: 'poison', 'midi-qol': { rollType: 'otherDamage' } }),
    ];
    const message = createMessage({ rolls }, { midi: { state: { isCritical: true } } });
    world.hooks.run('updateChatMessage', message, { rolls: [], system: { midi: { damageRollCount: 1 } } });
    world.hooks.run('updateChatMessage', message, { rolls: [] });
    world.hooks.run('updateChatMessage', message, { system: { midi: { progress: {} } } });

    expect(world.events()).toEqual(['roll.damage Actor.merric', 'roll.damage Actor.merric']);
    expect(world.heard[0]?.data).toMatchObject({
      critical: true,
      parts: [
        { amount: 9, type: 'slashing', properties: [] },
        { amount: 4, type: 'poison', properties: [], apart: true },
      ],
    });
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

test('what the game system has no name for is not passed on, and said once', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const heard: string[] = [];
  const own: PlaySource = {
    id: 'own',
    start: announce => {
      for (const event of ['strike', 'parry', 'parry']) {
        announce({ event, subject: 'Actor.bear', targets: [], certainty: 'recorded', ref: 'own', data: {} });
      }
    },
  };
  startCatalogue([own], ({ event }) => heard.push(event), listen, threeActions.events);
  expect(heard).toEqual(['strike']);
  expect(warn).toHaveBeenCalledOnce();
  expect(warn.mock.calls[0]?.join(' ')).toContain('own announces parry');
});
