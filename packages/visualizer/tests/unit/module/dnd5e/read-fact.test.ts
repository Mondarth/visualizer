import type { MachineDefinition } from '@mondarth/visualizer-api';
import { amountsUnder } from '@mondarth/visualizer-api';
import { describe, expect, test } from 'vitest';

import { castingOf } from '@module/dnd5e/casting';
import { capabilitiesOf } from '@module/dnd5e/capabilities';
import type { FactContext } from '@module/dnd5e/read-fact';
import { readFact } from '@module/dnd5e/read-fact';
import type { Dnd5eActor } from '@module/dnd5e/types';
import type { TurnInput } from '@module/dnd5e/turn-state';
import { followTurn } from '@module/dnd5e/follow-turn';
import { concentration2024 } from '@module/dnd5e/definitions/hold-person-2024';
import { reaction2024, turn2024 } from '@module/dnd5e/definitions/turn-2024';
import { houseRules5e } from '@module/dnd5e/definitions/house-rules-5e';
import { UNKNOWN_MULTIATTACK } from '@module/dnd5e/multiattack';
import { factsAt } from '@module/model/facts';
import { translateActivity } from '@module/dnd5e/translate-activity';
import { createActivity, english, petrifyingGaze } from '../../mocks/dnd5e';
import { createActor, createAttack, createUse } from '../../mocks/live';

type Items = Dnd5eActor['items'];
const weapon = (name: string, system: object): never => ({ name, type: 'weapon', system }) as never;
const halberd = weapon('Halberd', { attackType: 'melee', masteryOptions: [{ value: 'cleave' }] });
const spells = { spell1: { level: 1, value: 3, max: 4 }, spell2: { level: 2, value: 0, max: 0 } };

describe('what an actor can do', () => {
  const of = (items: unknown[], system: Dnd5eActor['system'] = {}): string[] => [
    ...capabilitiesOf(createActor({ items: items as Items & unknown[], system })),
  ];

  test.each([
    ['nothing in particular', [weapon('Bite', { attackType: 'melee', masteryOptions: null })], []],
    ['a mastered weapon with Cleave', [halberd], ['cleave']],
    ['one with Nick', [weapon('Dagger', { masteryOptions: [{ value: 'nick' }] })], ['nick']],
    ['one Light weapon', [weapon('Club', { properties: new Set(['lgt']), quantity: 1 })], []],
    ['a stack of them', [weapon('Dagger', { properties: new Set(['lgt']), quantity: 2 })], ['light-weapons']],
    [
      'something for a Bonus Action',
      [{ system: { activities: [{ activation: { type: 'bonus' } }] } }],
      ['bonus-action'],
    ],
  ])('%s', (_case, items, expected) => {
    expect(of(items)).toEqual(expected);
  });

  test('spell slots count even when expended, and not when there are none', () => {
    expect(of([], { spells: { spell1: { value: 0, max: 2 } } })).toEqual(['spell-slots']);
    expect(of([], { spells: { spell1: { value: 0, max: 0 } } })).toEqual([]);
  });
});

describe('what spells can be cast with', () => {
  const spell = (type: string, system: object = {}): unknown => ({
    type: 'spell',
    system: { level: 1, method: 'spell', prepared: 1, activities: [{ activation: { type } }], ...system },
  });
  const costsOf = (...items: unknown[]): string[] => [
    ...castingOf(createActor({ items: items as unknown as Items })).costs,
  ];

  test('goes by the spells that take a slot and are prepared', () => {
    expect(costsOf(spell('action'), spell('bonus'), spell('reaction', { method: 'pact' }))).toEqual([
      'action',
      'bonusAction',
      'reaction',
    ]);
    const others = [
      spell('bonus', { level: 0 }),
      spell('bonus', { prepared: 0 }),
      spell('bonus', { method: 'innate' }),
      spell('minute'),
      halberd,
    ];
    expect(costsOf(...others)).toEqual(['action']);
  });

  test('and by the slots left', () => {
    const left = (value: number, max: number): boolean =>
      castingOf(createActor({ system: { spells: { spell1: { value, max } } } })).slotsLeft;
    expect([left(1, 2), left(0, 2), left(0, 0)]).toEqual([true, false, false]);
    expect(castingOf(createActor()).slotsLeft).toBe(false);
  });
});

describe('what matters to a state', () => {
  const read = (
    definition: MachineDefinition,
    node: string,
    changes: Partial<FactContext> = {},
    input: Partial<TurnInput> = {},
  ): string[] => {
    const state = followTurn({ uses: [], features: new Set(), recorded: {}, current: true, ...input });
    const actor = createActor({
      items: [halberd] as unknown as Items,
      statuses: new Set(['incapacitated']),
      system: { spells, attributes: { hp: { value: 7, max: 30 } } },
    });
    const context: FactContext = { actor, state, targets: [], text: english, ...changes };
    return factsAt(definition, node)
      .flatMap(fact => readFact(fact, context))
      .map(({ label, value }) => `${label}: ${value}`);
  };
  const turn = turn2024();

  test('the Action', () => {
    expect(read(turn, 'action.available')).toEqual(['Incapacitated: yes', 'Actions: 1 of 1', 'Attacks left: 0']);
    expect(read(turn, 'action.spent', {}, { uses: [createUse()] })).toEqual(['Actions: 0 of 1']);
    const attacking = { uses: [createAttack({}, { mastery: null })], features: new Set(['extra-attack']) };
    expect(read(turn, 'action.attacking', {}, attacking)).toEqual(['Attacks left: 1']);
    const many = { uses: [createAttack({}, { mastery: null })], multiattack: UNKNOWN_MULTIATTACK };
    expect(read(turn, 'action.attacking', {}, many)).toEqual(['Attacks left: not known']);
  });

  test.each([
    ['is well', { hp: { value: 7, max: 30 } }, [], 'no'],
    ['has a condition that includes it', { hp: { value: 7, max: 30 } }, ['unconscious', 'incapacitated'], 'yes'],
    ['is dead', { hp: { value: 0, max: 30 } }, ['dead'], 'yes (dead)'],
    ['is at 0 Hit Points without any condition', { hp: { value: 0, max: 30 } }, [], 'yes (at 0 Hit Points)'],
    ['has no Hit Points filled in', { hp: { value: 0, max: 0 } }, [], 'no'],
    ['has none at all', {}, [], 'no'],
  ])('whether it can act, when it %s', (_case, attributes, statuses, expected) => {
    const actor = createActor({ statuses: new Set(statuses), system: { attributes } });
    expect(read(turn, 'action.available', { actor })[0]).toBe(`Incapacitated: ${expected}`);
    const unable = turn2024(undefined, { accessible: new Set(), incapacitated: true });
    expect(read(unable, 'action.unavailable', { actor })).toEqual([`Incapacitated: ${expected}`]);
  });

  test('a state that lasts goes by what is beside it', () => {
    expect(read(turn, 'bonus.spent')).toContain('Bonus Actions: 1 of 1');
    expect(read(reaction2024, 'spent')).toContain('Reactions: 1 of 1');
    const changed = amountsUnder(houseRules5e);
    expect(read(reaction2024, 'spent', { changed }, { amounts: { reaction: 2 } })).toEqual(
      expect.arrayContaining(['Reactions: 2 of 2', 'Change set: Two Reactions each round']),
    );
    const slot = ['Incapacitated: yes', 'Actions: 1 of 1', 'Level 1 spell slots: 3 of 4'];
    expect(read(turn, 'slot.spent').toSorted()).toEqual(slot.toSorted());
    const barred = turn2024(undefined, { accessible: new Set(['slot']), cannotCast: true });
    expect(read(barred, 'slot.unavailable').toSorted()).toEqual(slot.toSorted());
    expect(read(turn, 'slot.spent', { actor: createActor() })).toContain('Spell slots: none');
  });

  test('extra attacks', () => {
    expect(read(turn, 'grant.cleave.unavailable')).toEqual(['Weapons with Cleave: Halberd']);
    expect(read(turn, 'grant.light.unavailable')).toEqual(['Light weapons: none']);
    expect(read(turn, 'grant.light.available')).toContain('Bonus Actions: 1 of 1');
  });

  test('concentration depends on Hit Points', () => {
    expect(read(concentration2024, 'concentrating')).toEqual(['Hit Points: 7 of 30']);
  });

  test('a target shows only to whoever may know about it', async () => {
    const bear = createActor({
      system: {
        attributes: { ac: { value: 11 }, hp: { value: 19, max: 19 } },
        abilities: { con: { save: { value: 2 } } },
      },
    });
    const targets = [{ name: 'Black Bear', actor: bear }];
    const strike = createActivity({ type: 'attack', attack: { type: { value: 'melee' } } });
    const target = async (activity: typeof strike): Promise<MachineDefinition> =>
      (await translateActivity(activity, { ruleset: '2024', text: english }))[1] ?? expect.fail();
    const attacked = await target(strike);
    expect(read(attacked, 'attacking', { targets })).toEqual(['Black Bear: Armor Class: 11']);
    expect(read(attacked, 'attacking')).toEqual([]);
    const gazed = await target(petrifyingGaze);
    expect(read(gazed, 'resisting', { targets })).toEqual(['Black Bear: CON saves: +2']);
    const weak = [{ name: 'Bear', actor: createActor({ system: { abilities: { con: { save: { value: -1 } } } } }) }];
    expect(read(gazed, 'resisting', { targets: weak })).toEqual(['Bear: CON saves: −1']);
    expect(read(attacked, 'attacking', { targets: weak })).toEqual(['Bear: Armor Class: not known']);
  });
});
