import type { Observation } from '@mondarth/visualizer-api';
import { describe, expect, test } from 'vitest';

import type { DamageTrait, Defences, Evidence, Rule } from '@module/dnd5e/compare/evidence';
import { gather } from '@module/dnd5e/compare/evidence';
import type { DomainEvent } from '@module/dnd5e/definitions/vocabulary-5e';

const NONE: DamageTrait = { types: [], bypasses: [] };
const defences = (ac: number, resistance = NONE): Defences => ({
  ac,
  immunity: NONE,
  resistance,
  vulnerability: NONE,
  modifiers: {},
  modifierBypasses: [],
});

const NOTHING = { defencesOf: () => undefined, ruleOf: () => undefined };
const seen = (event: DomainEvent, more: Partial<Observation> = {}, ref = 'ChatMessage.roll'): Observation => ({
  event,
  subject: 'Actor.merric',
  targets: ['Actor.bear'],
  card: 'card',
  certainty: 'recorded',
  provenance: { origin: 'dnd5e', ref },
  data: {},
  ...more,
});
const rolled = (amount: number, ref?: string): Observation =>
  seen('roll.damage', { data: { parts: [{ amount, type: 'fire', properties: [] }] } }, ref);
const applied = (amount: number, message = 'ChatMessage.roll', subject = 'Actor.bear'): Observation =>
  seen('damage.applied', { subject, targets: [], data: { amount, message } }, 'updateActor');

/**
 * Gather several events.
 * @param events - The events, each with the bear's defences at that time, if there is a bear
 * @returns What was gathered
 */
const gatherAll = (...events: [Observation, Defences?][]): readonly Evidence[] =>
  events.reduce<readonly Evidence[]>(
    (all, [event, known]) => gather(all, event, { defencesOf: () => known, ruleOf: () => undefined }),
    [],
  );

describe('the evidence of damage', () => {
  test('puts together an attack, what the target had against it, and what was applied', () => {
    const all = gatherAll(
      [seen('roll.attack', { data: { total: 21, hit: true } }), defences(11)],
      [rolled(9), defences(11)],
      [applied(9)],
    );

    expect(all).toEqual([
      {
        id: 1,
        card: 'card',
        attack: { total: 21, hit: true },
        damage: { 'ChatMessage.roll': [{ amount: 9, type: 'fire', properties: [] }] },
        targets: { 'Actor.bear': { defences: defences(11), applied: 9 } },
      },
    ]);
  });

  test('holds the attack against the Armor Class at that time, and damage against the latest defences', () => {
    const resistant = { types: ['fire'], bypasses: [] };
    const [evidence] = gatherAll(
      [seen('roll.attack'), defences(11)],
      [rolled(9), defences(16, resistant)],
      [applied(4)],
      [rolled(9), defences(18)],
    );

    expect(evidence?.targets['Actor.bear']?.defences).toEqual(defences(11, resistant));
  });

  test('keeps each target’s save, and not those for Concentration', () => {
    const save = (subject: string, data: object): [Observation, Defences] => [
      seen('roll.save', { subject, targets: [], data: { ...data } }),
      defences(11),
    ];
    const [evidence] = gatherAll(
      save('Actor.bear', { total: 17, success: true }),
      save('Actor.wolf', { total: 4, success: false, kind: 'ability' }),
      save('Actor.bear', { total: 2, success: false, kind: 'concentration' }),
    );

    expect(evidence?.targets).toMatchObject({
      'Actor.bear': { save: { total: 17 } },
      'Actor.wolf': { save: { total: 4 } },
    });
  });

  test('keeps the attacks made from one card apart, also if their damage is applied late', () => {
    const all = gatherAll(
      [seen('roll.attack')],
      [rolled(9, 'first')],
      [seen('roll.attack')],
      [rolled(5, 'second')],
      [applied(9, 'first')],
      [applied(5, 'second')],
    );

    expect(all.map(({ targets }) => targets['Actor.bear']?.applied)).toEqual([9, 5]);
  });

  test('takes a roll that changed instead of the one before, and adds up what was applied', () => {
    const [evidence] = gatherAll([rolled(9)], [rolled(12)], [applied(12)], [applied(-12)], [applied(6)]);

    expect(evidence?.damage['ChatMessage.roll']).toMatchObject([{ amount: 12 }]);
    expect(evidence?.targets['Actor.bear']?.applied).toBe(6);
  });

  test('keeps the effects each target was given, by the message they come from or by what they are copies of', () => {
    const rule: Rule = { kind: 'other', onSave: 'none', effects: [{ id: 'Item.bless.ActiveEffect.a', name: 'Bless' }] };
    const gatherWith = (...events: Observation[]): readonly Evidence[] =>
      events.reduce<readonly Evidence[]>(
        (all, event) => gather(all, event, { defencesOf: () => undefined, ruleOf: () => rule }),
        [],
      );
    const used = seen('activity.use', { data: { item: 'Item.bless', activity: 'cast' } });
    const given = (subject: string, data: object): Observation => {
      const { card, ...event } = seen('effect.applied', { subject, targets: [], data: { sources: [], ...data } });
      expect(card).toBeDefined();
      return event;
    };
    const copied = { sources: ['Item.bless.ActiveEffect.a'] };
    const targetsOf = (...events: Observation[]) => gatherWith(used, ...events)[0]?.targets;

    expect(targetsOf(given('Actor.wolf', { ...copied, message: 'ChatMessage.card' }))).toEqual({
      'Actor.bear': {},
      'Actor.wolf': { effects: ['Item.bless.ActiveEffect.a'] },
    });
    expect(targetsOf(given('Actor.bear', copied), given('Actor.bear', copied))).toEqual({
      'Actor.bear': { effects: ['Item.bless.ActiveEffect.a'] },
    });
    // Somebody else has it for another reason, and other effects are not the activity's.
    for (const other of [
      given('Actor.wolf', copied),
      given('Actor.bear', { sources: ['Item.other'] }),
      given('Actor.bear', { message: 'ChatMessage.card' }),
      given('Actor.bear', { ...copied, message: 'ChatMessage.other' }),
    ]) {
      expect(targetsOf(other)).toEqual({ 'Actor.bear': {} });
    }
  });

  test('begins with a use only if it has effects', () => {
    const used = seen('activity.use', { data: { item: 'Item.sword', activity: 'attack' } });
    const all: readonly Evidence[] = [];
    expect(gather(all, used, { ...NOTHING, ruleOf: () => ({ kind: 'attack', onSave: 'none' }) })).toBe(all);
  });

  test('passes over what is not about damage, or has no card', () => {
    const all: readonly Evidence[] = [];
    const without = rolled(9);
    delete without.card;

    expect(gather(all, seen('movement'), NOTHING)).toBe(all);
    expect(gather(all, without, NOTHING)).toBe(all);
  });

  test('is kept for the latest cards only', () => {
    const events = Array.from({ length: 60 }, (_, index): [Observation] => [{ ...rolled(1), card: String(index) }]);

    expect(gatherAll(...events).map(({ card }) => card)).toEqual(events.slice(10).map(([{ card }]) => card));
  });

  test('keeps what the activity said when it was first used, and whether the attacker changes what counts', () => {
    const activity = { item: 'Item.fireball', activity: 'cast' };
    const rules = [
      undefined,
      { kind: 'save', dc: 15, onSave: 'half' },
      { kind: 'save', dc: 18, onSave: 'half' },
    ] as const;
    const events = [
      seen('roll.save', { data: activity }),
      seen('roll.save', { data: activity }),
      seen('roll.damage', { data: { ...activity, parts: [], special: true } }),
    ];
    const [evidence] = events.reduce<readonly Evidence[]>(
      (all, event, index) => gather(all, event, { defencesOf: () => undefined, ruleOf: () => rules[index] }),
      [],
    );
    expect(evidence).toMatchObject({ rule: rules[1], special: true });
  });
});

test('whoever is healed need not have been a target', () => {
  const heal = seen('roll.damage', { targets: [], data: { parts: [{ amount: 7, type: 'healing', properties: [] }] } });
  const given = applied(-7);
  const full = { ...given, data: { ...given.data, full: true } };
  expect(gatherAll([heal], [full, defences(11)])).toMatchObject([
    { targets: { 'Actor.bear': { defences: defences(11), applied: -7, full: true } } },
  ]);
  // Damage can change what it is held against, so that is not read afterwards.
  expect(gatherAll([{ ...rolled(7), targets: [] }], [applied(7), defences(11)])[0]?.targets).toEqual({
    'Actor.bear': { applied: 7 },
  });
});
