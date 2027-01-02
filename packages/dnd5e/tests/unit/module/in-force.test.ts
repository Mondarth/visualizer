import type { Change, RuleSet, TurnInQuestion } from '@mondarth/visualizer-api';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { blocks5e } from '@dnd5e/definitions/sets-5e';
import { compareConcentration } from '@dnd5e/compare/concentration';
import { createTurnReader } from '@dnd5e/turns';
import { putInForce } from '@module/model/blocks';
import { readOperand } from '@module/model/evaluate';
import { english } from '@mocks/dnd5e';
import { installFoundryMocks } from '@mocks/foundry';
import { createActor, createAttack, createUse } from '@mocks/live';

const TURN = { round: 1, combatant: 'merric' };

/**
 * Turn on a change set.
 * @param changes - What it changes
 * @returns The sets that are on
 */
function turnOn(...changes: Change[]): RuleSet[] {
  const words = { id: 'house', label: 'House', hint: '', system: 'dnd5e', source: 'test' };
  const { sets, unfit } = putInForce(blocks5e, [{ ...words, kind: 'homebrew', changes }]);
  expect(unfit).toEqual([]);
  return sets;
}
const turn = (more: Partial<TurnInQuestion> = {}): TurnInQuestion => ({
  ...{ id: 'merric', actor: createActor() as never, uses: [], events: [], spending: [], sets: [] },
  ...{ continued: false, current: true, now: TURN },
  ...more,
});

beforeEach(() => {
  const { game } = installFoundryMocks();
  game.i18n.localize.mockImplementation(english);
  game.i18n.format.mockImplementation(english);
});
afterEach(() => {
  putInForce(blocks5e);
});

test('a rule that a set changes counts at once, also for a turn that was read before', () => {
  const reader = createTurnReader();
  const notes = (): readonly string[] => reader.read(turn({ uses: [createAttack()] })).notes;
  expect(notes()).toEqual([]);
  turnOn({ block: 'rules', table: 'rules', id: 'extra-attack', do: 'change', value: { scope: {} } });
  expect(notes()).toEqual(['attacks left: 1']);
  putInForce(blocks5e);
  expect(notes()).toEqual([]);
});

test('a way to attack that a set adds has its place in the turn, under its own name', () => {
  const reader = createTurnReader();
  const melee = { op: 'compare', left: { event: 'melee' }, is: '=', right: { value: true } };
  const value = {
    label: 'Follow-up',
    about: ['follow-up'],
    unlockedBy: { when: melee },
    when: melee,
    gives: {
      'attack.way': { value: 'follow-up' },
      'attack.cost': { value: 'bonusAction' },
      'turn.part': { value: 'grant.follow-up' },
    },
  };
  const isThere = (): boolean => reader.charts.some(({ nodes }) => nodes.some(({ id }) => id === 'grant.follow-up'));
  expect(isThere()).toBe(false);
  turnOn({ block: 'rules', table: 'rules', id: 'follow-up', do: 'add', value });
  expect(isThere()).toBe(true);
  const { lists, ways } = reader.read(
    turn({ uses: [createAttack({ id: 'one' }), createAttack({ id: 'two' }, { weapon: 'club', baseItem: 'club' })] }),
  );
  expect(lists[0]?.lines.map(({ label }) => label)).toContain('Follow-up');
  expect(ways.get('two')).toContain('Follow-up');
});

test('what an activation takes can be changed', () => {
  const reader = createTurnReader();
  const spent = (): unknown[] =>
    reader.read(turn({ uses: [createUse({ activation: 'bonus' })] })).budgets.map(({ max }) => max);
  expect(spent()).toEqual([0, 1, 0]);
  turnOn({ block: 'vocabulary', table: 'activations', id: 'bonus', do: 'change', value: { pays: 'action' } });
  expect(spent()).toEqual([1, 0, 0]);
});

test('a comparison keeps to the game system, whatever formula the table plays by', () => {
  turnOn({
    ...{ block: 'formulas', table: 'formulas', id: 'concentration.dc', do: 'change' },
    value: { formula: 'floor(@damage / 2)' },
  });
  const dc = { calculated: 'concentration.dc' };
  expect(readOperand(dc, { ruleset: '2024', event: { amount: 8 } })).toBe(4);

  const care = { asks: true, endsOnFailure: true, endsOnDrop: true, clears: true };
  const evidence = { id: 1, actor: 'Actor.merric', effects: ['held'], damage: { amount: 8 }, asked: { dc: 10 } };
  expect(compareConcentration(evidence, care, false)).toMatchObject([{ expected: 10, result: 'expected' }]);
});
