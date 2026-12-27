import { describe, expect, test } from 'vitest';

import type { Expression } from '@module/model/definition';
import type { EvaluationContext, Truth } from '@module/model/evaluate';
import { evaluate } from '@module/model/evaluate';

const yes: Expression = { op: 'compare', left: { value: 1 }, is: '=', right: { value: 1 } };
const no: Expression = { op: 'not', of: yes };
const unknown: Expression = {
  op: 'opaque',
  summary: 'A macro',
  provenance: { origin: 'cat', ref: 'macro' },
};
const compare = (left: unknown, is: '<' | '<=' | '>' | '>=' | '!=', right: number): [Expression, EvaluationContext] => [
  { op: 'compare', left: { event: 'left' }, is, right: { value: right } },
  { event: { left } },
];

describe('evaluate', () => {
  test.each<[string, Expression, Truth]>([
    ['all, with one false and one unknown', { op: 'all', of: [unknown, no] }, false],
    ['all, with one unknown', { op: 'all', of: [yes, unknown] }, 'unknown'],
    ['any, with one true and one unknown', { op: 'any', of: [unknown, yes] }, true],
    ['any, with one unknown', { op: 'any', of: [no, unknown] }, 'unknown'],
    ['any, with none true', { op: 'any', of: [no, no] }, false],
    ['not, of something unknown', { op: 'not', of: unknown }, 'unknown'],
    ['a formula', { op: 'compare', left: { formula: '1d4' }, is: '=', right: { value: 1 } }, 'unknown'],
    ['a status nobody can report', { op: 'hasStatus', role: 'self', status: 'prone' }, 'unknown'],
  ])('%s', (_name, expression, outcome) => {
    expect(evaluate(expression, {})).toBe(outcome);
  });

  test.each<[[Expression, EvaluationContext], Truth]>([
    [compare(1, '<', 2), true],
    [compare(2, '<=', 2), true],
    [compare(1, '>', 2), false],
    [compare(2, '>=', 2), true],
    [compare(1, '!=', 2), true],
    [compare('one', '<', 2), 'unknown'],
    [compare(undefined, '!=', 2), 'unknown'],
  ])('compares %j', ([expression, context], outcome) => {
    expect(evaluate(expression, context)).toBe(outcome);
  });

  test('reads participants, statuses and lists', () => {
    const context: EvaluationContext = {
      event: { properties: ['lgt'] },
      unlock: { weapon: 'axe' },
      read: (role, path) => (role === 'self' && path === 'weapon' ? 'axe' : undefined),
      hasStatus: (_role, status) => status === 'prone',
    };
    const all: Expression = {
      op: 'all',
      of: [
        { op: 'compare', left: { role: 'self', path: 'weapon' }, is: '=', right: { unlock: 'weapon' } },
        { op: 'hasStatus', role: 'self', status: 'prone' },
        { op: 'includes', list: { event: 'properties' }, value: { value: 'lgt' } },
      ],
    };
    expect(evaluate(all, context)).toBe(true);
    expect(evaluate({ op: 'includes', list: { event: 'missing' }, value: { value: 'lgt' } }, context)).toBe('unknown');
  });
});
