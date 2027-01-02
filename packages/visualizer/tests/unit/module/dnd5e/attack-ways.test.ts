import { describe, expect, test } from 'vitest';

import { followTurn } from '@module/dnd5e/follow-turn';
import type { Spent, TurnInput, TurnState } from '@module/dnd5e/turn-state';
import type { Budget } from '@module/dnd5e/definitions/vocabulary-5e';
import { createAttack, createUse } from '../../mocks/live';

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

const ownTurn = (...attacks: Data[]): TurnInput['uses'] =>
  attacks.map((data, index) => ({ ...createAttack({ id: `${index + 1}` }), attack: { data } }));
const SURGE = createUse({ id: 'surge', activation: null, identifier: 'action-surge' });
const BONUS = createUse({ id: 'bonus', activation: 'bonus' });

const follow = (uses: TurnInput['uses'], features: string[] = [], current = true): TurnState =>
  followTurn({ uses, features: new Set(features), recorded: {}, current });

const spent = ({ budgets }: TurnState): Record<Budget, Omit<Spent, 'of'>> => {
  const range = ({ min, max }: Spent): Omit<Spent, 'of'> => ({ min, max });
  return {
    action: range(budgets.action),
    bonusAction: range(budgets.bonusAction),
    reaction: range(budgets.reaction),
  };
};

// Each attack's ways as short names, such as `light+nick`.
const names = ({ uses }: TurnState): string[][] =>
  uses.flatMap(({ ways }) =>
    ways ? [ways.map(({ grant, modifier }) => (modifier ? `${grant}+${modifier}` : grant)).sort()] : [],
  );

const once = { min: 1, max: 1 };
const never = { min: 0, max: 0 };

describe('what each attack was made with', () => {
  test('Extra Attack: two attacks are one action', () => {
    const result = follow(ownTurn(halberd, halberd), ['extra-attack']);
    expect(names(result)[0]).toEqual(['attack-action']);
    expect(spent(result)).toEqual({ action: once, bonusAction: never, reaction: never });
  });

  test('the highest number of attacks applies, not the sum', () => {
    const result = follow(ownTurn(...Array<Data>(4).fill(greatsword)), ['extra-attack', 'two-extra-attacks']);
    expect(names(result)).toEqual([['attack-action'], ['attack-action'], ['attack-action'], []]);
  });

  test('four attacks with a weapon in each hand', () => {
    const result = follow(ownTurn(shortsword, shortsword, scimitar, shortsword), ['extra-attack', 'dual-wielder']);
    expect(names(result).every(ways => ways.length > 0)).toBe(true);
    expect(spent(result)).toEqual({ action: once, bonusAction: once, reaction: never });
  });

  test('four attacks with a two-handed weapon', () => {
    const result = follow(
      ownTurn(halberd, { ...halberd, target: 'wolf' }, halberd, { ...halberd, activation: 'bonus' }),
      ['extra-attack', 'polearm-master'],
    );
    expect(names(result)[3]).toEqual(['polearm-master']);
    expect(names(result).every(ways => ways.length > 0)).toBe(true);
    expect(spent(result)).toEqual({ action: once, bonusAction: once, reaction: never });
  });

  test('Great Weapon Master needs a critical hit or a kill', () => {
    const features = ['great-weapon-master'];
    expect(names(follow(ownTurn(greatsword, greatsword), features))).toEqual([['attack-action'], []]);
    expect(names(follow(ownTurn({ ...greatsword, killed: true }, greatsword), features))).toEqual([
      ['attack-action'],
      ['great-weapon-master'],
    ]);
  });

  test('Nick without Dual Wielder: a third attack, and the Bonus Action may still be free', () => {
    const three = follow(ownTurn(shortsword, shortsword, scimitar), ['extra-attack']);
    expect(names(three)[2]).toEqual(['light', 'light+nick']);
    expect(spent(three).bonusAction).toEqual({ min: 0, max: 1 });

    const four = follow(ownTurn(shortsword, shortsword, scimitar, shortsword), ['extra-attack']);
    expect(names(four)[3]).toEqual([]);
  });

  test('Nick is settled where the Bonus Action went on something else', () => {
    const result = follow([BONUS, ...ownTurn(shortsword, scimitar)]);
    expect(names(result)).toEqual([['attack-action'], ['light+nick']]);
  });

  test('Action Surge brings a second Attack action, but not a second Nick or Cleave', () => {
    const features = ['extra-attack', 'action-surge'];
    const four = follow([SURGE, ...ownTurn(...Array<Data>(4).fill(greatsword))], features);
    expect(spent(four).action).toEqual({ min: 2, max: 2 });

    const cleaves = ['bear', 'wolf', 'bear', 'wolf', 'bear', 'wolf'].map(target => ({ ...halberd, target }));
    expect(names(follow([SURGE, ...ownTurn(...cleaves)], features)).filter(ways => ways.length === 0)).toHaveLength(1);

    const nicks = [shortsword, scimitar, shortsword, scimitar, shortsword, scimitar];
    const nicked = names(follow([SURGE, BONUS, ...ownTurn(...nicks)], features));
    expect(nicked.filter(list => list.length === 0)).toHaveLength(1);
  });

  test('Light needs a different Light weapon', () => {
    expect(names(follow(ownTurn(shortsword, shortsword)))).toEqual([['attack-action'], []]);
    expect(names(follow(ownTurn(greatsword, scimitar)))).toEqual([['attack-action'], []]);
  });

  test('Cleave needs a hit and a second target', () => {
    const second = { ...halberd, target: 'wolf' };
    expect(names(follow(ownTurn(halberd, second)))).toEqual([['attack-action'], ['cleave']]);
    expect(names(follow(ownTurn(halberd, halberd)))[1]).toEqual([]);
    expect(names(follow(ownTurn({ ...halberd, hit: false }, second)))[1]).toEqual([]);
  });

  test("an attack in somebody else's turn is a Reaction, and may still cleave", () => {
    const later = (id: string, data: Data, combatant = 'bear'): TurnInput['uses'][number] => ({
      ...createAttack({ id, turn: { round: 1, combatant } }),
      attack: { data },
    });
    const wolf = { ...halberd, target: 'wolf' };
    const own = ownTurn(halberd, wolf);
    const result = follow([...own, later('3', halberd), later('4', wolf)], [], false);
    expect(names(result)).toEqual([['attack-action'], ['cleave'], ['reaction'], ['cleave']]);
    expect(spent(result).reaction).toEqual(once);
    expect(result.unexplained).toEqual([]);
    // Once, in the same turn, and only after one that allows it.
    const last = (...uses: TurnInput['uses']): string[] | undefined => names(follow(uses, [], false)).at(-1);
    expect(last(...own, later('3', halberd), later('4', wolf), later('5', halberd))).toEqual([]);
    expect(last(...own, later('3', halberd), later('4', wolf, 'wolf'))).toEqual([]);
    expect(last(...own, later('3', shortsword), later('4', wolf))).toEqual([]);
  });

  test('a recorded grant is not second-guessed', () => {
    const attacks = ownTurn(halberd, { ...halberd, target: 'wolf' });
    const [first, second] = attacks;
    const recorded = [first, { ...second, attack: { ...second?.attack, recorded: 'cleave' } }] as TurnInput['uses'];
    expect(names(follow(attacks, ['extra-attack']))[1]).toEqual(['attack-action', 'cleave']);
    expect(names(follow(recorded, ['extra-attack']))[1]).toEqual(['cleave']);
  });

  test('what could not be checked is allowed, and says so', () => {
    const unknownHit = { ...halberd, hit: undefined };
    const [, second] = follow(ownTurn(unknownHit, { ...halberd, target: 'wolf' })).uses;
    expect(second?.ways).toEqual([
      { grant: 'cleave', cost: 'none', abilityModifier: 'onlyIfNegative', verified: false },
    ]);
  });

  test('Two-Weapon Fighting restores the ability modifier', () => {
    const damage = (features: string[]): string[] | undefined =>
      follow(ownTurn(shortsword, scimitar), features).uses[1]?.ways?.map(way => way.abilityModifier);
    expect(new Set(damage([]))).toEqual(new Set(['onlyIfNegative']));
    expect(new Set(damage(['two-weapon-fighting']))).toEqual(new Set(['normal']));
  });

  test('stays quick for the longest turn there is', () => {
    const features = ['three-extra-attacks', 'dual-wielder', 'action-surge'];
    const attacks = Array.from({ length: 12 }, (_, index) => (index % 2 ? scimitar : shortsword));
    const started = performance.now();
    follow([SURGE, ...ownTurn(...attacks)], features);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  test('no attacks cost nothing', () => {
    expect(spent(follow([]))).toEqual({ action: never, bonusAction: never, reaction: never });
  });
});
