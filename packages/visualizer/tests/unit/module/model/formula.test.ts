import { beforeAll, describe, expect, test } from 'vitest';

import { createDescriber, describeOperation } from '@module/diagram/describe';
import { describeFormula } from '@module/diagram/describe-formula';
import type { Operand } from '@module/model/definition';
import { CONCENTRATION_DC } from '@module/model/definitions/formulas-5e';
import { concentration2024 } from '@module/model/definitions/hold-person-2024';
import { dnd5e2024 } from '@module/model/definitions/vocabulary-5e';
import type { EvaluationContext } from '@module/model/evaluate';
import { evaluate, readOperand } from '@module/model/evaluate';
import { calculate, parseFormula, valuesIn } from '@module/model/formula';
import { formulaOf, registerFormulas } from '@module/model/formulas';
import { validateDefinitions } from '@module/model/validate';
import { registerVocabulary } from '@module/model/vocabulary';
import { english } from '../../mocks/dnd5e';
import { threeActions, threeActionTurn } from '../../mocks/three-actions';

const VALUES: Record<string, unknown> = { damage: 24, none: 0, name: 'Merric' };
const work = (text: string): number | undefined => {
  const formula = parseFormula(text);
  return formula && calculate(formula, id => VALUES[id]);
};

describe('a formula', () => {
  test.each([
    ['1 + 2 * 3', 7],
    ['(1 + 2) * 3', 9],
    ['10 - 4 - 3', 3],
    ['12 / 3 / 2', 2],
    ['-@damage + 2.5', -21.5],
    ['--1', 1],
    ['floor(7 / 2)', 3],
    ['ceil(7 / 2)', 4],
    ['min(30, max(10, floor(@damage / 2)))', 12],
    ['max(1, 5, 3)', 5],
    [' 4 ', 4],
  ])('%s is worked out', (text, value) => {
    expect(work(text)).toBe(value);
  });

  test.each(['@lost', '@lost + 1', '1 + @lost', 'max(10, @lost)', '-@lost', '@name', '2d6', '2d6 + 3', '1 / @none'])(
    '%s is not known, and nothing is made up for it',
    text => {
      expect(parseFormula(text)).toBeDefined();
      expect(work(text)).toBeUndefined();
    },
  );

  test.each([
    '',
    '1 +',
    '1 2',
    '(1',
    'max(1',
    'max 1',
    'max()',
    'floor(1, 2)',
    'sqrt(4)',
    'constructor(1)',
    '1d8[fire]',
    '1 % 2',
    ')',
  ])('%j cannot be read', text => {
    expect(parseFormula(text)).toBeUndefined();
  });

  test('tells what it reads', () => {
    const formula = parseFormula('max(@a, -@b.c, 1d6) + @a') ?? expect.fail();
    expect(valuesIn(formula)).toEqual(['a', 'b.c']);
  });
});

describe('in words', () => {
  const say = (text: string, read?: (id: string) => unknown): string =>
    describeFormula(parseFormula(text) ?? expect.fail(), { text: english, terms: dnd5e2024, ...(read && { read }) });

  test.each([
    ['min(30, max(10, floor(@damage / 2)))', 'half of the damage taken, rounded down, at least 10, at most 30'],
    ['ceil((2d6kh1 + 3) / 2)', 'half of (2d6kh1 + 3), rounded up'],
    ['1 - (2 + 3) * -4', '1 − (2 + 3) × −4'],
    ['1 - (2 - 3) - 4', '1 − (2 − 3) − 4'],
    ['12 / (3 * 2)', '12 ÷ (3 × 2)'],
    ['1 + @damage / 2', '1 + (half of the damage taken)'],
    ['max(@damage, 1d6, 3)', 'the highest of the damage taken, 1d6, 3'],
    ['min(@damage, @lost)', 'the lowest of the damage taken, @lost'],
    ['max(1, 2)', 'the highest of 1, 2'],
  ])('%s', (text, words) => {
    expect(say(text)).toBe(words);
  });

  test('says where each value comes from', () => {
    expect(say('floor(@damage / 2)', id => VALUES[id])).toBe('half of 24 (the damage taken), rounded down');
    expect(say('@damage', () => undefined)).toBe('the damage taken');
  });
});

describe('the formulas of the rules', () => {
  const dc: Operand = { calculated: CONCENTRATION_DC };
  test.each([
    ['2024', 7, 10],
    ['2024', 23, 11],
    ['2024', 90, 30],
    ['2014', 90, 45],
  ])('by those of %s, %i damage makes the DC %i', (ruleset, amount, expected) => {
    expect(readOperand(dc, { ruleset, event: { amount } })).toBe(expected);
  });

  test('stay unknown without the damage, or without the rules', () => {
    expect(readOperand(dc, { ruleset: '2024' })).toBeUndefined();
    expect(readOperand(dc, { event: { amount: 7 } })).toBeUndefined();
    expect(readOperand({ formula: '@damage' }, { event: { amount: 7 } })).toBeUndefined();
    expect(readOperand({ formula: '1d8[fire]' }, {})).toBeUndefined();
  });

  test('are what the chart of Concentration shows', () => {
    const describer = createDescriber([concentration2024], english);
    const [save] = concentration2024.nodes.find(({ id }) => id === 'tested')?.entry ?? [];
    expect(save && describeOperation(save, describer)).toBe(
      'CON saving throw, DC half of the damage taken, rounded down, at least 10, at most 30',
    );
    const lost = createDescriber([], english);
    expect(save && describeOperation(save, lost)).toContain(CONCENTRATION_DC);
  });

  test('are looked for in a chart', () => {
    const chart = structuredClone(concentration2024);
    chart.nodes
      .find(({ id }) => id === 'tested')
      ?.entry?.push({
        do: 'spend',
        role: 'source',
        resource: 'action',
        amount: { calculated: 'lost' },
      });
    expect(validateDefinitions([chart])).toEqual(['concentration-2024: unknown formula lost']);
  });
});

test('damage of a formula with several phrases keeps apart from its type', () => {
  const say = (formula: string): string =>
    describeOperation(
      { do: 'damage', role: 'target', amount: { formula }, type: 'fire' },
      createDescriber([concentration2024], english),
    );
  expect(say('floor((8d6) / 2)')).toBe('(half of 8d6, rounded down) fire damage');
  expect(say('8d6 + @mod')).toBe('8d6 + @mod fire damage');
  expect(say('1d8[fire]')).toBe('1d8[fire] fire damage');
});

test.each([
  ['healing', '2d4 + 2 Hit Points'],
  ['temphp', '2d4 + 2 temporary Hit Points'],
  ['maximum', '2d4 + 2 to maximum Hit Points'],
  ['fire', '2d4 + 2 fire damage'],
])('%s is not called damage if it is none', (type, words) => {
  const operation = { do: 'damage', role: 'target', amount: { formula: '2d4 + 2' }, type } as const;
  expect(describeOperation(operation, createDescriber([], english))).toBe(words);
});

describe('another game', () => {
  const provenance = { origin: 'user', ref: 'test' } as const;
  beforeAll(() => {
    registerVocabulary(threeActions);
    registerFormulas(threeActions.id, [{ id: 'wounds', formula: 'max(0, @force - @guard)', provenance }]);
  });

  test('has its own', () => {
    const context: EvaluationContext = {
      ruleset: threeActions.id,
      event: { force: 5 },
      read: (role, path) => (role === 'target' && path === 'system.guard' ? 2 : undefined),
    };
    expect(readOperand({ calculated: 'wounds' }, context)).toBe(3);
    expect(evaluate({ op: 'compare', left: { calculated: 'wounds' }, is: '>', right: { value: 2 } }, context)).toBe(
      true,
    );
    expect(formulaOf(threeActions.id, CONCENTRATION_DC)).toBeUndefined();
    const wound = { do: 'damage', role: 'target', amount: { calculated: 'wounds' }, type: '' } as const;
    expect(describeOperation(wound, createDescriber([threeActionTurn], english))).toContain(
      'the force − the guard, at least 0',
    );
  });

  test('is refused if they are wrong', () => {
    const entry = { id: 'wounds', formula: '@force', provenance };
    expect(() => {
      registerFormulas(threeActions.id, [
        entry,
        entry,
        { ...entry, id: 'a', formula: '1 +' },
        { ...entry, id: 'b', formula: '@damage' },
      ]);
    }).toThrow('Formulas of three-actions: wounds is there twice; a cannot be read; b reads unknown value damage');
    expect(formulaOf(threeActions.id, 'wounds')?.formula).toBe('max(0, @force - @guard)');
    expect(() => {
      registerFormulas('lost', [entry]);
    }).toThrow('wounds reads unknown value force');
  });
});
