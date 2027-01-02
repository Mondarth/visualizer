import type { OutsideTraits, RecordedUse } from '@mondarth/visualizer-api';
import { NO_TURN } from '@mondarth/visualizer-api';
import { describe, expect, test } from 'vitest';

import type { CombatRecord } from '@module/live/record';
import { applyReport, emptyRecord } from '@module/live/record';
import type { OutsideRules } from '@module/outside/rules';
import { amountSpent, DEFAULT_RULES, isAllowed, spendingOf } from '@module/outside/rules';
import { createUse } from '../../mocks/live';

const ACTOR = 'Actor.merric';

const rulesWith = (rules: Partial<OutsideRules>): OutsideRules => ({ ...DEFAULT_RULES, ...rules });

const use = (id: string, changes: Partial<RecordedUse> = {}, traits: Partial<OutsideTraits> = {}): RecordedUse =>
  createUse({
    id,
    combatant: ACTOR,
    turn: NO_TURN,
    identifier: id,
    outside: { type: 'feat', limited: true, attacks: 1, ...traits },
    ...changes,
  });
const strike = (id: string, kind: 'attack' | 'begun' = 'attack', attacks = 2): RecordedUse =>
  use(id, { kind }, { type: 'weapon', category: 'attack', attacks });

const SWORD = strike('sword');
const SPELL = use('shield', {}, { type: 'spell', category: 'spell' });
const POTION = createUse({
  id: 'potion',
  combatant: ACTOR,
  turn: NO_TURN,
  identifier: 'potion',
  outside: { type: 'consumable', attacks: 1 },
});

// Reports uses one after another, and tells which were refused.
const play = (rules: OutsideRules, uses: RecordedUse[], from = emptyRecord()): [CombatRecord, string[]] => {
  const refused: string[] = [];
  const record = uses.reduce((before, reported) => {
    const after = applyReport(before, { type: 'use', use: reported }, rules);
    if (after.uses.at(-1)?.refused) refused.push(reported.id);
    return after;
  }, from);
  return [record, refused];
};
const spentIn = (rules: OutsideRules, { spent = [] }: CombatRecord): number => {
  const spending = spendingOf(rules, spent, ACTOR);
  return spending ? amountSpent(spending) : 0;
};

describe('the basic rule', () => {
  test.each([
    [{}, [true, true, true]],
    [{ basis: 'nothing' }, [false, false, true]],
    [{ basis: 'switches' }, [false, false, true]],
    [{ basis: 'switches', categories: ['attack'] }, [true, false, true]],
    [{ basis: 'switches', categories: ['spell'] }, [false, true, true]],
    [{ basis: 'limit' }, [true, true, true]],
  ] as [Partial<OutsideRules>, boolean[]][])('%o decides about attacks, spells and the rest', (rules, expected) => {
    expect([SWORD, SPELL, POTION].map(item => isAllowed(rulesWith(rules), [], item))).toEqual(expected);
  });

  test('what is known too little of is of no category, and costs nothing', () => {
    const unknown = createUse({ id: 'unknown', combatant: ACTOR, turn: NO_TURN });
    expect(isAllowed(rulesWith({ basis: 'nothing' }), [], unknown)).toBe(true);
    const limit = rulesWith({ basis: 'limit' });
    expect(spentIn(limit, play(limit, [unknown])[0])).toBe(0);
  });
});

describe('exceptions', () => {
  const exceptions = [{ type: 'spell', identifier: 'shield', name: 'Shield', ruling: 'allowed' }] as const;

  test('for a kind of item go before the basic rule, but not for another type with the same identifier', () => {
    const rules = rulesWith({ basis: 'nothing', exceptions: [...exceptions] });
    expect(isAllowed(rules, [], SPELL)).toBe(true);
    expect(isAllowed(rules, [], use('shield', {}, { type: 'equipment', category: 'attack' }))).toBe(false);
  });

  test('for a single item go before those for its kind', () => {
    const rules = rulesWith({ exceptions: [...exceptions] });
    const own = use('shield', {}, { type: 'spell', category: 'spell', ruling: 'forbidden' });
    expect(isAllowed(rules, [], own)).toBe(false);
  });

  test('do not count towards the limit', () => {
    const rules = rulesWith({ basis: 'limit', exceptions: [...exceptions] });
    const [record, refused] = play(rules, [use('dash'), SPELL, use('hide')]);
    expect(refused).toEqual(['hide']);
    expect(spentIn(rules, record)).toBe(1);
  });
});

describe('the limit', () => {
  const rules = rulesWith({ basis: 'limit' });

  test('counts only what takes one of the budget', () => {
    const [, refused] = play(rules, [use('ritual'), POTION, use('dash')]);
    expect(refused).toEqual(['dash']);
  });

  test('takes as many attacks for one Action as the actor can make, once each is rolled', () => {
    const [record, refused] = play(rules, [
      strike('1', 'begun'),
      strike('1'),
      strike('1'),
      strike('2', 'begun'),
      strike('2'),
      strike('3', 'begun'),
    ]);
    expect(refused).toEqual(['3']);
    expect(spentIn(rules, record)).toBe(1);
    expect(play(rules, [strike('1', 'attack', 1), strike('2', 'attack', 1)])[1]).toEqual(['2']);
  });

  test('is each actor’s own', () => {
    expect(play(rules, [use('dash'), use('hide', { combatant: 'Actor.bear' })])[1]).toEqual([]);
  });

  test('begins anew once the GM resets it, for one or for all', () => {
    const [record] = play(rules, [use('dash')]);
    const one = rulesWith({ basis: 'limit', grants: [{ actor: ACTOR, grant: 1 }] });
    const all = rulesWith({ basis: 'limit', grant: 1 });
    expect(play(one, [use('hide')], record)[1]).toEqual([]);
    expect(play(all, [use('hide')], record)[1]).toEqual([]);
    const other = rulesWith({ basis: 'limit', grants: [{ actor: 'Actor.bear', grant: 1 }] });
    expect(play(other, [use('hide')], record)[1]).toEqual(['hide']);
  });

  test('is not spent again by what goes on after the GM reset it', () => {
    const [record] = play(rules, [use('dash')]);
    const reset = rulesWith({ basis: 'limit', grant: 1 });
    expect(spentIn(reset, play(reset, [use('dash')], record)[0])).toBe(0);
  });

  test('is not regained by deleting the chat card', () => {
    const [record] = play(rules, [use('dash')]);
    const after = applyReport(record, { type: 'retract', id: 'dash' }, rules);
    expect(play(rules, [use('hide')], after)[1]).toEqual(['hide']);
  });
});

test('what was judged once stays so as the rules change', () => {
  const none = rulesWith({ basis: 'nothing' });
  const [refused] = play(none, [SPELL]);
  expect(play(DEFAULT_RULES, [SPELL], refused)[1]).toEqual(['shield']);
  const [allowed] = play(DEFAULT_RULES, [SPELL]);
  expect(play(none, [SPELL], allowed)[1]).toEqual([]);
});
