import { describe, expect, test } from 'vitest';

import { catCardRefiner } from '@module/dnd5e/cat/card-refiner';
import type { CardContext, CardReading } from '@module/dnd5e/card-reading';
import { readCard } from '@module/dnd5e/card-reading';
import type { Dnd5eMessage } from '@module/dnd5e/types';
import { midiCardRefiner } from '@module/dnd5e/midi-qol/card-refiner';
import { BEAR, createActor, createActorEffect, createBlessCard, createMessage } from '../../mocks/live';

const context = (changes: Partial<CardContext> = {}): CardContext => ({
  follows: [],
  actor: createActor({ effects: [createActorEffect({ id: 'concentrating' })] }),
  findActor: () => undefined,
  ...changes,
});
const roll = (total: number, changes: object = {}, system: object = {}): Dnd5eMessage =>
  createMessage(
    { id: 'roll', type: 'attack', rolls: [{ total, ...changes }] },
    { origin: { id: 'card' }, activation: undefined, ...system },
  );

describe('with dnd5e alone', () => {
  test('a weapon counts once for each roll, and its card not at all once rolled from', () => {
    expect(readCard(createMessage(), context())).toMatchObject({
      kind: 'begun',
      waitsFor: { role: 'source', for: 'roll' },
    });
    expect(readCard(createMessage(), context({ follows: [roll(15)] }))).toBeUndefined();
    const attack = readCard(roll(15, {}, { mastery: 'cleave' }), context());
    expect(attack).toMatchObject({ kind: 'attack', name: 'Halberd', targets: [BEAR.token] });
    expect(attack?.waitsFor).toBeUndefined();
    expect(attack?.attack?.data).toMatchObject({ mastery: 'cleave', melee: true, hit: true, baseItem: 'halberd' });
    expect(attack?.attack?.data['properties']).toEqual(['hvy', 'rch', 'two']);
  });

  test.each([
    ['at the AC', roll(11), true],
    ['below it', roll(10), false],
    ['a critical hit', roll(5, { isCritical: true }), true],
    ['a fumble', roll(30, { isFumble: true }), false],
    ['no target', roll(15, {}, { targets: [] }), undefined],
    ['an unknown AC', roll(15, {}, { targets: [{ ...BEAR, ac: null }] }), undefined],
  ])('whether it hit: %s', (_case, message, hit) => {
    expect(readCard(message, context())?.attack?.data['hit']).toBe(hit);
  });

  test('whether it was thrown, and whether the target is down', () => {
    const findActor = (): ReturnType<typeof createActor> =>
      createActor({ system: { attributes: { hp: { value: 0 } } } });
    const data = readCard(roll(15, {}, { mode: 'thrown-offhand' }), context({ findActor }))?.attack?.data;
    expect(data).toMatchObject({ melee: false, killed: true });
    expect(readCard(roll(5), context({ findActor }))?.attack?.data['killed']).toBe(false);
  });

  test('a spell counts by its card, not by its rolls', () => {
    const spell = { item: { id: 'ray', name: 'Ray', type: 'spell', uuid: 'Actor.merric.Item.ray' } };
    expect(readCard(createMessage({}, spell), context())).toMatchObject({ kind: 'use', waitsFor: { for: 'roll' } });
    expect(readCard(roll(15, {}, spell), context())).toBeUndefined();
  });

  test('an activity goes on until its damage is rolled, unless it missed', () => {
    const getAssociatedActivity = (): never => ({ labels: { damages: [{ damageType: 'slashing' }] } }) as never;
    const damage = createMessage({ id: 'damage', type: 'damage' });
    const waitOf = (message: Dnd5eMessage, follows: Dnd5eMessage[] = []): string | undefined => {
      const wait = readCard(message, context({ follows }))?.waitsFor;
      return wait && `${wait.role} ${wait.for}`;
    };
    expect(waitOf(roll(15, {}, {}), [])).toBeUndefined();
    const hit = { ...roll(15), getAssociatedActivity };
    expect(waitOf(hit)).toBe('source damage');
    expect(waitOf(hit, [damage])).toBeUndefined();
    expect(waitOf({ ...roll(5), getAssociatedActivity })).toBeUndefined();

    const save = createMessage(
      { getAssociatedActivity },
      { activity: { id: 'breath', type: 'save' }, targets: [BEAR, BEAR] },
    );
    const saved = createMessage({ id: 'save', type: 'save' });
    expect(waitOf(save, [saved])).toBe('target roll');
    expect(waitOf(save, [saved, saved])).toBe('source damage');
    expect(waitOf(save, [saved, saved, damage])).toBeUndefined();
  });

  test('effects wait to be applied, until they are, or concentration ends', () => {
    expect(readCard(createBlessCard(), context())).toMatchObject({
      name: 'Bless',
      spellSlot: true,
      waitsFor: { role: 'target', for: 'application' },
    });
    for (const applied of [
      { system: { origin: { message: 'ChatMessage.bless' } } },
      { origin: 'Actor.merric.Item.bless.ActiveEffect.blessed' },
      { _stats: { duplicateSource: 'Actor.merric.Item.bless.ActiveEffect.blessed' } },
    ]) {
      const findActor = (): ReturnType<typeof createActor> => createActor({ effects: [createActorEffect(applied)] });
      expect(readCard(createBlessCard(), context({ findActor }))?.waitsFor).toBeUndefined();
    }
    expect(readCard(createBlessCard(), context({ actor: createActor() }))?.waitsFor).toBeUndefined();
  });

  test('a private roll does not say what was used, or on whom', () => {
    const reading = readCard(createMessage({ whisper: ['gm'], type: 'attack' }), context());
    expect(reading).toMatchObject({ kind: 'attack', targets: [] });
    expect(reading).not.toHaveProperty('name');
    expect(reading).not.toHaveProperty('activity');
    expect(reading?.attack?.data['target']).toBeUndefined();
  });

  test('other messages are no uses', () => {
    expect(readCard(createMessage({ type: 'base' }), context())).toBeUndefined();
    expect(readCard(createMessage({}, { item: undefined }), context())).toBeUndefined();
  });
});

describe('with midi-qol', () => {
  // As recorded from midi-qol 14.7.5: a target that was missed has no `hit`.
  const results = (result: object): object => ({ scene: { bear: { uuid: BEAR.token, targets: true, ...result } } });
  const refine = (message: Dnd5eMessage, changes?: Partial<CardContext>): CardReading => {
    const plain = readCard(message, context(changes));
    if (!plain) throw new Error('Not a use');
    return midiCardRefiner.refine(plain, message, context(changes));
  };
  const finished = { confirmed: true, savesResolved: true, finished: true };

  test('leaves a card without its data alone', () => {
    const plain = readCard(createMessage(), context());
    expect(refine(createMessage())).toEqual(plain);
  });

  test("an attack is rolled on the activity's own card", () => {
    const missed = { attackRollCount: 1, damageRollCount: 1, progress: finished, records: results({}), state: {} };
    const reading = refine(createMessage({}, { mastery: 'cleave', midi: missed }));
    expect(reading).toMatchObject({ kind: 'attack', attack: { data: { hit: false, critical: false } } });
    expect(reading.waitsFor).toBeUndefined();

    const critical = { ...missed, records: results({ hit: true }), state: { isCritical: true } };
    expect(refine(createMessage({}, { midi: critical })).attack?.data).toMatchObject({ hit: true, critical: true });
    expect(refine(createMessage({}, { midi: { attackRollCount: 1 } })).attack?.data['hit']).toBeUndefined();
  });

  test('says who it is waiting for', () => {
    expect(refine(createMessage({}, { midi: { state: {} } }))).toMatchObject({
      kind: 'begun',
      waitsFor: { for: 'roll' },
    });
    const stopped = { attackRollCount: 1, progress: { confirmed: true }, records: results({ hit: true }), state: {} };
    expect(refine(createMessage({}, { midi: stopped })).waitsFor).toEqual({ role: 'source', for: 'choice' });

    const getAssociatedActivity = (): never => ({ target: { prompt: true, template: { type: 'cone' } } }) as never;
    const gaze = { activity: { id: 'gaze', type: 'save' }, effects: ['.ActiveEffect.restrained'] };
    const placing = createMessage({ getAssociatedActivity }, { ...gaze, midi: { hasEffects: true } });
    expect(refine(placing).waitsFor).toEqual({ role: 'source', for: 'placement' });

    const failed = { progress: finished, records: results({}), state: {} };
    expect(refine(createMessage({}, { ...gaze, midi: failed })).waitsFor?.for).toBe('application');
    const rolling = { ...failed, progress: {} };
    expect(refine(createMessage({}, { ...gaze, midi: rolling })).waitsFor).toEqual({ role: 'target', for: 'roll' });
    const saved = { ...failed, records: results({ saved: true }) };
    expect(refine(createMessage({}, { ...gaze, midi: saved })).waitsFor).toBeUndefined();
    expect(refine(createBlessCard({ midi: { progress: finished, state: {} } })).waitsFor?.for).toBe('application');
  });

  test('waits for damage or healing that has not been rolled', () => {
    const getAssociatedActivity = (): never => ({ labels: { damages: [{ damageType: 'healing' }] } }) as never;
    const heal = (midi: object): Dnd5eMessage =>
      createMessage(
        { getAssociatedActivity },
        { activity: { id: 'heal', type: 'heal' }, midi: { state: {}, ...midi } },
      );
    expect(refine(heal({})).waitsFor).toEqual({ role: 'source', for: 'damage' });
    expect(refine(heal({ damageRollCount: 1 })).waitsFor).toBeUndefined();
    expect(refine(heal({ progress: finished })).waitsFor).toBeUndefined();
  });

  test('whether the target is down goes by whether it was hit', () => {
    const findActor = (): ReturnType<typeof createActor> =>
      createActor({ system: { attributes: { hp: { value: 0 } } } });
    const midi = { attackRollCount: 1, records: results({}), state: {} };
    expect(refine(createMessage({}, { midi }), { findActor }).attack?.data['killed']).toBe(false);
  });

  test("CAT marks Cleave's extra attack", () => {
    const marked = { attackRollCount: 1, state: { workflowOptions: { cat: { masteryCleave: true } } } };
    const message = createMessage({}, { midi: marked });
    const reading = refine(message);
    expect(catCardRefiner.refine(reading, message, context()).attack?.recorded).toBe('cleave');
    expect(catCardRefiner.refine(reading, createMessage(), context())).toBe(reading);
  });
});
