import { beforeEach, describe, expect, test } from 'vitest';

import type { EvaluationContext } from '@module/model/evaluate';
import { grantOptions, grantsIn } from '@module/model/grants';
import type { Abilities, Rule } from '@module/model/rules';
import { ask, combine, registerRules, rulesOf } from '@module/model/rules';
import { registerVocabulary } from '@module/model/vocabulary';
import { english } from '../../mocks/dnd5e';
import { threeActionRules, threeActions } from '../../mocks/three-actions';

const abilities = (features: string[] = [], capabilities?: string[]): Abilities => ({
  features: new Set(features),
  ...(capabilities && { capabilities: new Set(capabilities) }),
});

/**
 * Ask a question, with the rules that gave the answer.
 * @param question - The ID of the question
 * @param about - What it is asked about
 * @param has - What the actor has
 * @param context - What conditions can read
 * @param ruleset - Whose rules answer it
 * @returns The answer, and the IDs of the rules
 */
const answer = (
  question: string,
  about: string,
  has: Abilities = abilities(),
  context: EvaluationContext = {},
  ruleset = '2024',
): unknown[] => {
  const { value, from } = ask(ruleset, question, { about, abilities: has, context });
  return [value, ...from.map(({ id }) => id)];
};

describe('the rules of 2024', () => {
  test('have a name each, and answer what is possible', () => {
    const labels = rulesOf('2024').map(({ label }) => label);
    expect(labels.filter(label => english(label) === label)).toEqual([]);
    expect(rulesOf('1974')).toEqual([]);
  });

  test('take the highest number of attacks, not the sum', () => {
    const attack = { event: { activation: 'action' } };
    expect(answer('attack.count', 'attack-action')).toEqual([1]);
    expect(answer('attack.count', 'attack-action', abilities(['extra-attack']), attack)).toEqual([2, 'extra-attack']);
    expect(answer('attack.count', 'attack-action', abilities(['three-extra-attacks', 'extra-attack']), attack)).toEqual(
      [4, 'three-extra-attacks'],
    );
  });

  test('let the more specific rule decide', () => {
    const light = { properties: ['lgt'], weapon: 'dagger', mastery: 'nick' };
    const context = { event: light, unlock: { weapon: 'club', mastery: null } };
    expect(answer('attack.cost', 'light', abilities(), context)).toEqual(['none', 'nick']);
    expect(answer('attack.cost', 'light', abilities([], ['light-weapons']), context)).toEqual(['bonusAction', 'light']);
    const club = { event: { ...light, mastery: 'slow' }, unlock: context.unlock };
    expect(answer('attack.cost', 'light', abilities(), club)).toEqual(['bonusAction', 'light']);
    // Whether it has Nick is not known.
    expect(answer('attack.cost', 'light', abilities(), { event: { ...light, mastery: undefined } })[0]).toBeUndefined();
    const fighter = abilities(['two-weapon-fighting']);
    expect(answer('attack.abilityModifier', 'light', fighter, context)).toEqual(['normal', 'two-weapon-fighting']);
  });

  test('make up the ways to attack', () => {
    const grants = grantsIn(rulesOf('2024'));
    expect(grants.map(({ id }) => id)).toEqual([
      'attack-action',
      'light',
      'dual-wielder',
      'cleave',
      'polearm-master',
      'great-weapon-master',
      'reaction',
    ]);
    expect(grants[3]).toMatchObject({ cost: 'none', attacks: 1, limit: 'turn', partOfAttackAction: false });
    const [plain, nick] = grantOptions(rulesOf('2024'), new Set(['two-weapon-fighting'])).filter(
      ({ grant }) => grant.id === 'light',
    );
    expect(plain?.grant).toMatchObject({ cost: 'bonusAction', partOfAttackAction: false, abilityModifier: 'normal' });
    expect(nick).toMatchObject({
      modifier: { id: 'nick' },
      grant: { cost: 'none', partOfAttackAction: true, abilityModifier: 'normal', limit: 'attackAction' },
    });
  });
});

describe('another game', () => {
  beforeEach(() => {
    registerVocabulary(threeActions);
    registerRules(threeActions.id, threeActionRules);
  });
  const strike = (question: string, has = abilities([], []), context: EvaluationContext = {}): unknown[] =>
    answer(question, 'strike', has, context, threeActions.id);
  const after = (strikes: number, landed?: boolean): EvaluationContext => ({
    event: { landed },
    read: (_role, path) => (path === 'turn.strikes' ? strikes : undefined),
  });

  test('has answers that add up, and that are worked out', () => {
    expect(strike('strike.penalty', undefined, after(2, true))).toEqual([10, 'tiring']);
    expect(strike('strike.penalty', undefined, after(2, false))).toEqual([12, 'tiring', 'guarded']);
  });

  test('does not make up what is not known', () => {
    expect(strike('strike.penalty', undefined, after(2))).toEqual([undefined, 'guarded']);
    expect(strike('strike.penalty', undefined, { event: { landed: true } })).toEqual([undefined, 'tiring']);
    expect(strike('strike.lost')).toEqual([undefined]);
    expect(answer('strike.cost', 'strike', abilities(), {}, 'lost')).toEqual([undefined]);
  });

  test('has the rule with the most conditions decide, and what holds without any', () => {
    expect(strike('strike.cost')).toEqual([1]);
    expect(strike('strike.cost', abilities(['sweep'], []))).toEqual([2, 'sweep']);
    expect(strike('strike.cost', abilities(['sweep'], ['long-arms']))).toEqual([0, 'long-sweep']);
    expect(strike('strike.most', abilities(['sweep'], []))).toEqual([5, 'sweep']);
  });

  test('is refused if its rules are wrong', () => {
    const [tiring, guarded, sweep] = threeActionRules as [Rule, Rule, Rule];
    const wrong: Rule[] = [
      tiring,
      tiring,
      sweep,
      { ...sweep, id: 'rival', scope: { feature: 'other' }, gives: { 'strike.cost': { value: 3 } } },
      { ...sweep, id: 'same', scope: { feature: 'third' } },
      { ...sweep, id: 'elsewhere', about: ['shove'], gives: { 'strike.cost': { value: 3 } } },
      { ...guarded, id: 'lost', scope: { needs: 'wings' }, gives: { 'strike.lost': { value: 1 } } },
      {
        ...guarded,
        id: 'late',
        unlockedBy: { when: { op: 'hasStatus', role: 'self', status: 'x' }, answering: { gone: true } },
        when: { op: 'compare', left: { event: 'missing' }, is: '=', right: { value: 1 } },
      },
    ];
    expect(() => {
      registerRules(threeActions.id, wrong);
    }).toThrow(
      'Rules of three-actions: tiring is there twice; sweep and rival answer strike.cost equally specifically; ' +
        'rival and same answer strike.cost equally specifically; lost needs unknown capability wings; ' +
        'lost answers unknown question strike.lost; late reads unknown property missing; late asks unknown question gone',
    );
    expect(rulesOf(threeActions.id)).toBe(threeActionRules);
    expect(() => {
      registerRules('lost', []);
    }).toThrow('Rules of lost: there is no vocabulary');
    const [light] = rulesOf('2024').filter(({ id }) => id === 'light') as [Rule];
    expect(() => {
      registerRules('2024', [{ ...light, gives: { 'attack.cost': { value: 'gold' } } }]);
    }).toThrow('light gives unknown answer gold to attack.cost');
  });

  test('does not choose between rules that contradict each other', () => {
    const [, , sweep] = threeActionRules as [Rule, Rule, Rule];
    const rival: Rule = { ...sweep, id: 'rival', gives: { 'strike.cost': { value: 3 } } };
    const question = threeActions.questions?.find(({ id }) => id === 'strike.cost') ?? expect.fail();
    const { value, from } = combine(question, [sweep, rival], threeActions);
    expect(value).toBeUndefined();
    expect(from.map(({ id }) => id)).toEqual(['sweep', 'rival']);
  });
});
