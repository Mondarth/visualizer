import { describe, expect, test } from 'vitest';

import type { Attacker, Attribution, ObservedAttack } from '@module/model/attribute-attacks';
import { attributeAttacks } from '@module/model/attribute-attacks';
import { attackGrants2024, grantModifiers2024 } from '@module/model/definitions/attack-grants-2024';

type Data = Record<string, unknown>;

const weapon = (id: string, mastery: string | null, properties: string[]): Data => ({
  weapon: id,
  baseItem: id,
  mastery,
  properties,
  melee: true,
  activation: 'action',
  target: 'bear',
  hit: true,
  critical: false,
  killed: false,
});
const shortsword = weapon('shortsword', 'vex', ['fin', 'lgt']);
const scimitar = weapon('scimitar', 'nick', ['fin', 'lgt']);
const halberd = weapon('halberd', 'cleave', ['hvy', 'rch', 'two']);
const greatsword = weapon('greatsword', 'graze', ['hvy', 'two']);

const ownTurn = (...attacks: Data[]): ObservedAttack[] =>
  attacks.map((data, index) => ({ id: `${index + 1}`, turn: 'own', ownTurn: true, data }));

const attribute = (
  attacks: ObservedAttack[],
  features: string[] = [],
  budgets?: NonNullable<Attacker['budgets']>,
): Attribution =>
  attributeAttacks(
    attacks,
    { features: new Set(features), ...(budgets && { budgets }) },
    attackGrants2024,
    grantModifiers2024,
  );

// Each attack's ways as short names, such as `light+nick`.
const names = ({ attacks }: Attribution): string[][] =>
  attacks.map(({ ways }) => ways.map(({ grant, modifier }) => (modifier ? `${grant}+${modifier}` : grant)).sort());

const once = { min: 1, max: 1 };
const never = { min: 0, max: 0 };

describe('attributeAttacks', () => {
  test('Extra Attack: two attacks are one action', () => {
    const result = attribute(ownTurn(halberd, halberd), ['extra-attack']);
    expect(names(result)[0]).toEqual(['attack-action']);
    expect(result.spent).toEqual({ action: once, bonusAction: never, reaction: never });
  });

  test('the highest number of attacks applies, not the sum', () => {
    const result = attribute(ownTurn(...Array<Data>(4).fill(greatsword)), ['extra-attack', 'two-extra-attacks']);
    expect(names(result)).toEqual([['attack-action'], ['attack-action'], ['attack-action'], []]);
  });

  test('four attacks with a weapon in each hand', () => {
    const result = attribute(ownTurn(shortsword, shortsword, scimitar, shortsword), ['extra-attack', 'dual-wielder']);
    expect(names(result).every(ways => ways.length > 0)).toBe(true);
    expect(result.spent).toEqual({ action: once, bonusAction: once, reaction: never });
  });

  test('four attacks with a two-handed weapon', () => {
    const result = attribute(
      ownTurn(halberd, { ...halberd, target: 'wolf' }, halberd, { ...halberd, activation: 'bonus' }),
      ['extra-attack', 'polearm-master'],
    );
    expect(names(result)[3]).toEqual(['polearm-master']);
    expect(names(result).every(ways => ways.length > 0)).toBe(true);
    expect(result.spent).toEqual({ action: once, bonusAction: once, reaction: never });
  });

  test('Great Weapon Master needs a critical hit or a kill', () => {
    const features = ['great-weapon-master'];
    expect(names(attribute(ownTurn(greatsword, greatsword), features))).toEqual([['attack-action'], []]);
    expect(names(attribute(ownTurn({ ...greatsword, killed: true }, greatsword), features))).toEqual([
      ['attack-action'],
      ['great-weapon-master'],
    ]);
  });

  test('Nick without Dual Wielder: a third attack, and the Bonus Action may still be free', () => {
    const three = attribute(ownTurn(shortsword, shortsword, scimitar), ['extra-attack']);
    expect(names(three)[2]).toEqual(['light', 'light+nick']);
    expect(three.spent.bonusAction).toEqual({ min: 0, max: 1 });

    const four = attribute(ownTurn(shortsword, shortsword, scimitar, shortsword), ['extra-attack']);
    expect(names(four)[3]).toEqual([]);
  });

  test('Nick is settled where the Bonus Action went on something else', () => {
    const result = attribute(ownTurn(shortsword, scimitar), [], { bonusAction: 0 });
    expect(names(result)).toEqual([['attack-action'], ['light+nick']]);
  });

  test('Action Surge brings a second Attack action, but not a second Nick or Cleave', () => {
    const features = ['extra-attack', 'action-surge'];
    const surge = { action: 2 };
    expect(attribute(ownTurn(...Array<Data>(4).fill(greatsword)), features, surge).spent.action).toEqual({
      min: 2,
      max: 2,
    });

    const cleaves = ['bear', 'wolf', 'bear', 'wolf', 'bear', 'wolf'].map(target => ({ ...halberd, target }));
    expect(names(attribute(ownTurn(...cleaves), features, surge)).filter(ways => ways.length === 0)).toHaveLength(1);

    const nicks = [shortsword, scimitar, shortsword, scimitar, shortsword, scimitar];
    const spentBonus = { action: 2, bonusAction: 0 };
    expect(names(attribute(ownTurn(...nicks), features, spentBonus)).filter(ways => ways.length === 0)).toHaveLength(1);
  });

  test('Light needs a different Light weapon', () => {
    expect(names(attribute(ownTurn(shortsword, shortsword)))).toEqual([['attack-action'], []]);
    expect(names(attribute(ownTurn(greatsword, scimitar)))).toEqual([['attack-action'], []]);
  });

  test('Cleave needs a hit and a second target', () => {
    const second = { ...halberd, target: 'wolf' };
    expect(names(attribute(ownTurn(halberd, second)))).toEqual([['attack-action'], ['cleave']]);
    expect(names(attribute(ownTurn(halberd, halberd)))[1]).toEqual([]);
    expect(names(attribute(ownTurn({ ...halberd, hit: false }, second)))[1]).toEqual([]);
  });

  test("an attack in somebody else's turn is a Reaction, and may still cleave", () => {
    const later = (id: string, data: Data): ObservedAttack => ({ id, turn: 'other', ownTurn: false, data });
    const result = attribute([
      ...ownTurn(halberd, { ...halberd, target: 'wolf' }),
      later('3', halberd),
      later('4', { ...halberd, target: 'wolf' }),
    ]);
    expect(names(result)).toEqual([['attack-action'], ['cleave'], ['reaction'], ['cleave']]);
    expect(result.spent.reaction).toEqual(once);
  });

  test('a recorded grant is not second-guessed', () => {
    const attacks = ownTurn(halberd, { ...halberd, target: 'wolf' });
    const [first, second] = attacks;
    const recorded = [first, { ...second, recorded: 'cleave' }] as ObservedAttack[];
    expect(names(attribute(attacks, ['extra-attack']))[1]).toEqual(['attack-action', 'cleave']);
    expect(names(attribute(recorded, ['extra-attack']))[1]).toEqual(['cleave']);
  });

  test('what could not be checked is allowed, and says so', () => {
    const unknownHit = { ...halberd, hit: undefined };
    const [, second] = attribute(ownTurn(unknownHit, { ...halberd, target: 'wolf' })).attacks;
    expect(second?.ways).toEqual([
      { grant: 'cleave', cost: 'none', abilityModifier: 'onlyIfNegative', verified: false },
    ]);
  });

  test('Two-Weapon Fighting restores the ability modifier', () => {
    const damage = (features: string[]): string[] | undefined =>
      attribute(ownTurn(shortsword, scimitar), features).attacks[1]?.ways.map(way => way.abilityModifier);
    expect(new Set(damage([]))).toEqual(new Set(['onlyIfNegative']));
    expect(new Set(damage(['two-weapon-fighting']))).toEqual(new Set(['normal']));
  });

  test('stays quick for the longest turn there is', () => {
    const features = ['three-extra-attacks', 'dual-wielder', 'action-surge'];
    const attacks = Array.from({ length: 12 }, (_, index) => (index % 2 ? scimitar : shortsword));
    const started = performance.now();
    attribute(ownTurn(...attacks), features, { action: 2 });
    expect(performance.now() - started).toBeLessThan(1000);
  });

  test('no attacks cost nothing', () => {
    expect(attribute([])).toEqual({ attacks: [], spent: { action: never, bonusAction: never, reaction: never } });
  });
});
