import type { Blocks, Change, EditionSet, FormulaEntry, Rule, RuleSet, Vocabulary } from '@mondarth/visualizer-api';
import { blocksOf, generalEvents } from '@mondarth/visualizer-api';
import { beforeEach, expect, test } from 'vitest';

import { applySets, activeRuleSets, loadSystem, offerSystem } from '@module/api/systems';
import { registerHouseRules } from '@module/house-rules/settings';
import { putInForce } from '@module/model/blocks';
import { readOperand } from '@module/model/evaluate';
import { formulaOf } from '@module/model/formulas';
import { ask, rulesOf } from '@module/model/rules';
import { vocabularyOf } from '@module/model/vocabulary';
import { installFoundryMocks } from '../../mocks/foundry';
import { describeThreeActions, editionOf } from '../../mocks/three-actions';

const provenance = { origin: 'rules', ref: 'Made up' };
const toll: Rule = { id: 'toll', label: 'Toll', about: ['bridge'], gives: { cost: { value: 1 } }, provenance };
const luck: FormulaEntry = { id: 'luck', formula: '2 + 3', provenance };
const terms: Vocabulary = {
  id: 'first',
  budgets: [{ id: 'coin', label: 'Coin', plural: 'Coins', amount: 1, counter: 'turn.coins' }],
  activations: [],
  resources: [],
  events: [],
  properties: [],
  rolls: [],
  questions: [{ id: 'cost', combine: 'mostSpecific' }],
};
/** Two editions, of which the second has no rules or formulas. */
const blocks: Blocks[] = [
  { vocabulary: terms, formulas: [luck], rules: [toll] },
  { vocabulary: { ...terms, id: 'second' } },
];

const setOf = (id: string, kind: RuleSet['kind'], ...changes: Change[]): RuleSet => ({
  ...{ id, kind, label: `The ${id}`, hint: '', system: 'made-up', source: 'test', changes },
});
const coins = (amount: number): Change => ({
  ...{ block: 'vocabulary', table: 'budgets', id: 'coin', do: 'change', value: { amount } },
});
const cost = (value: number): Change => ({
  ...{ block: 'rules', table: 'rules', id: 'toll', do: 'change', value: { gives: { cost: { value } } } },
});
const amountOf = (basis?: 'expected'): number | undefined => vocabularyOf('first', basis)?.budgets[0]?.amount;
const answer = (ruleset = 'first'): unknown =>
  ask(ruleset, 'cost', { about: 'bridge', abilities: { features: new Set() } }).value;

beforeEach(() => {
  putInForce(blocks);
});

test('play goes by every set that is on, and comparisons only by corrections', () => {
  const house = setOf('house', 'homebrew', cost(5), {
    ...{ block: 'formulas', table: 'formulas', id: 'luck', do: 'change', value: { formula: '7' } },
  });
  const fix = setOf('fix', 'correction', coins(3), cost(2));
  // A correction is below homebrew, whichever was turned on first.
  expect(putInForce(blocks, [fix, house])).toEqual({ sets: [house, fix], unfit: [] });
  expect([amountOf(), amountOf('expected')]).toEqual([3, 3]);
  expect(answer()).toBe(5);
  expect(rulesOf('first', 'expected')).toMatchObject([
    { label: 'Toll', gives: { cost: { value: 2 } }, provenance: { origin: 'set', ref: 'The fix' } },
  ]);
  expect(readOperand({ calculated: 'luck' }, { ruleset: 'first' })).toBe(7);
  expect(readOperand({ calculated: 'luck' }, { ruleset: 'first', basis: 'expected' })).toBe(5);

  putInForce(blocks);
  expect([amountOf(), answer(), formulaOf('first', 'luck')?.formula]).toEqual([1, 1, '2 + 3']);
});

test('the first set that changes something decides it, and the rest of the others counts', () => {
  const one = setOf('one', 'homebrew', cost(5));
  const two = setOf('two', 'homebrew', cost(6), coins(2));
  putInForce(blocks, [one, two]);
  expect([answer(), amountOf()]).toEqual([5, 2]);
  putInForce(blocks, [two, one]);
  expect(answer()).toBe(6);
});

test('an entry is added to every edition, and taken away or changed where there is one', () => {
  const { id, label, about, gives } = toll;
  const value = { label, about, gives };
  putInForce(blocks, [setOf('everywhere', 'homebrew', { block: 'rules', table: 'rules', id, do: 'add', value })]);
  expect([answer('first'), answer('second')]).toEqual([1, 1]);
  putInForce(blocks, [setOf('changed', 'homebrew', cost(4))]);
  expect([answer('first'), answer('second')]).toEqual([4, undefined]);
  putInForce(blocks, [setOf('free', 'homebrew', { block: 'rules', table: 'rules', id, do: 'remove' })]);
  expect([answer('first'), rulesOf('second')]).toEqual([undefined, []]);
});

test.each<[string, Change, string]>([
  ['changes what is not there', { ...cost(1), id: 'gone' }, 'rules has no gone to change'],
  ['names no table', { ...coins(1), table: 'dice' }, 'vocabulary has no dice'],
  ['names no table of a chart', { ...coins(1), block: 'charts' }, 'charts has no budgets'],
  ['answers an unknown question', { ...cost(1), value: { gives: { price: { value: 1 } } } }, 'unknown question price'],
  ['has an unreadable formula', { ...cost(1), value: { gives: { cost: { formula: '2 +' } } } }, 'cannot be read'],
  ['reads an unknown value', { ...cost(1), value: { gives: { cost: { formula: '@luck' } } } }, 'unknown value luck'],
])('a set that %s is left out as a whole, and the others stay', (_what, change, problem) => {
  const good = setOf('good', 'homebrew', coins(2));
  const bad = setOf('bad', 'homebrew', cost(9), change);
  const { sets, unfit } = putInForce(blocks, [bad, good]);
  expect(sets).toEqual([good]);
  expect(unfit.map(({ set, error }) => [set, String(error)])).toEqual([[bad, expect.stringContaining(problem)]]);
  expect([answer(), amountOf()]).toEqual([1, 2]);
});

test('blocks with something wrong leave what was there before', () => {
  expect(() => putInForce([{ vocabulary: terms, formulas: [{ ...luck, formula: '!' }] }])).toThrow('cannot be read');
  expect([answer(), amountOf('expected')]).toEqual([1, 1]);
});

test('a set can change what the code relies on, but not take it away', () => {
  const needs = { budgets: ['coin'], questions: ['cost'] };
  const more = setOf('more', 'homebrew', coins(2));
  const none = setOf('none', 'homebrew', { block: 'vocabulary', table: 'budgets', id: 'coin', do: 'remove' });
  const { sets, unfit } = putInForce(blocks, [none, more], needs);
  expect(sets).toEqual([more]);
  expect(unfit).toEqual([{ set: none, error: new Error('first lacks coin in budgets; second lacks coin in budgets') }]);
  expect(amountOf()).toBe(2);
  // Nothing else keeps the set from being used.
  expect(putInForce(blocks, [none]).unfit).toEqual([]);
});

test('an edition without what the code relies on is refused, and what was there before stays', () => {
  const needs = { rules: ['toll'], formulas: ['luck', 'fate'] };
  expect(() => putInForce(blocks, [], needs)).toThrow(
    'first lacks fate in formulas; second lacks toll in rules; second lacks luck in formulas; second lacks fate in formulas',
  );
  expect(answer()).toBe(1);
});

const edition = (more: Partial<EditionSet> = {}): EditionSet => editionOf({ vocabulary: terms, rules: [toll] }, more);

test('an edition is a set that only adds, and has what can happen in any game', () => {
  const [first, second] = blocksOf([edition(), edition({ id: 'second', vocabularyOf: 'first', changes: [] })]);
  // Where a rule comes from stays as the game system says.
  expect(first).toEqual({ vocabulary: { ...terms, events: generalEvents }, rules: [toll] });
  expect(second).toEqual({ vocabulary: { ...terms, id: 'second', events: generalEvents } });
});

test.each([
  ['changes something', { changes: [coins(2)] }, 'nothing below it that it could change, such as coin'],
  ['adds something twice', { changes: [...edition().changes, { ...coins(2), do: 'add' }] }, 'coin is twice in budgets'],
  ['changes a chart', { changes: [{ ...coins(2), block: 'charts', table: 'transitions' }] }, 'no transitions for an'],
  ['names no table', { changes: [{ ...coins(2), table: 'dice' }] }, 'vocabulary has no dice'],
  ['needs an edition that is not there', { vocabularyOf: 'zeroth' }, 'first needs zeroth before it'],
  ['has no proper version', { version: 0.5 }, 'first has no version'],
] as [string, Partial<EditionSet>, string][])('an edition that %s is refused', (_what, more, problem) => {
  expect(() => blocksOf([edition(more)])).toThrow(problem);
});

test.each([true, false])('a set that does not fit is not in force, which a GM is told (%s)', async isGM => {
  const { game, ui } = installFoundryMocks({ system: 'three-actions', isGM });
  registerHouseRules();
  const sets = [setOf('bad', 'homebrew', { ...cost(1), id: 'gone' }), setOf('good', 'homebrew')];
  offerSystem('three-actions', describeThreeActions({ sets }));
  applySets();
  loadSystem('three-actions');
  await game.settings.set('mondarth-visualizer', 'houseRules', ['bad', 'good']);
  expect(activeRuleSets().map(({ id }) => id)).toEqual(['good']);
  expect(ui.notifications.warn).toHaveBeenCalledTimes(isGM ? 1 : 0);
});
