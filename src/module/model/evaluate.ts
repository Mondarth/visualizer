import type { Expression, Operand, Role, Ruleset } from './definition';
import type { Formula } from './formula';
import { calculate, parseFormula } from './formula';
import { formulaOf } from './formulas';
import { vocabularyOf } from './vocabulary';

/** The outcome of a condition. What cannot be determined is `unknown`, never assumed. */
export type Truth = boolean | 'unknown';

/** What an expression can read. Anything missing, or read as `undefined`, makes the outcome `unknown`. */
export interface EvaluationContext {
  /** Whose formulas and values count. */
  ruleset?: Ruleset;
  event?: Record<string, unknown>;
  unlock?: Record<string, unknown>;
  read?: (role: Role, path: string) => unknown;
  hasStatus?: (role: Role, status: string) => boolean | undefined;
}

/**
 * Work out a formula with the values of the vocabulary.
 * @param formula - The formula
 * @param context - What it can read
 * @returns The result, or `undefined` if anything in it is not known
 */
function workOut(formula: Formula, context: EvaluationContext): number | undefined {
  const values = vocabularyOf(context.ruleset)?.values;
  return calculate(formula, id => {
    const from = values?.find(value => value.id === id)?.from;
    return from && readOperand(from, context);
  });
}

/**
 * Read the value of an operand.
 * @param operand - The operand
 * @param context - What it can read
 * @returns The value, or `undefined` if it is not known
 */
export function readOperand(operand: Operand, context: EvaluationContext): unknown {
  if ('value' in operand) return operand.value;
  if ('role' in operand) return context.read?.(operand.role, operand.path);
  if ('event' in operand) return context.event?.[operand.event];
  if ('unlock' in operand) return context.unlock?.[operand.unlock];
  const formula =
    'formula' in operand ? parseFormula(operand.formula) : formulaOf(context.ruleset, operand.calculated)?.parts;
  return formula && workOut(formula, context);
}

/**
 * Compare two values.
 * @param left - The left value
 * @param is - The comparison
 * @param right - The right value
 * @returns The outcome, `unknown` if either value is, or if they have no order
 */
function compare(left: unknown, is: Extract<Expression, { op: 'compare' }>['is'], right: unknown): Truth {
  if (left === undefined || right === undefined) return 'unknown';
  if (is === '=') return left === right;
  if (is === '!=') return left !== right;
  if (typeof left !== 'number' || typeof right !== 'number') return 'unknown';
  switch (is) {
    case '<':
      return left < right;
    case '<=':
      return left <= right;
    case '>':
      return left > right;
    case '>=':
      return left >= right;
  }
}

/**
 * Evaluate a condition as far as what is known allows.
 * @param expression - The condition
 * @param context - What it can read
 * @returns Whether it holds, or `unknown`
 */
export function evaluate(expression: Expression, context: EvaluationContext): Truth {
  switch (expression.op) {
    case 'all':
    case 'any': {
      // One false settles "all" and one true settles "any", whatever else is unknown.
      const settles = expression.op === 'any';
      const outcomes = expression.of.map(part => evaluate(part, context));
      if (outcomes.includes(settles)) return settles;
      return outcomes.includes('unknown') ? 'unknown' : !settles;
    }
    case 'not': {
      const outcome = evaluate(expression.of, context);
      return outcome === 'unknown' ? outcome : !outcome;
    }
    case 'compare':
      return compare(readOperand(expression.left, context), expression.is, readOperand(expression.right, context));
    case 'includes': {
      const list = readOperand(expression.list, context);
      const value = readOperand(expression.value, context);
      return Array.isArray(list) && value !== undefined ? list.includes(value) : 'unknown';
    }
    case 'hasStatus':
      return context.hasStatus?.(expression.role, expression.status) ?? 'unknown';
    case 'recalled': {
      const remembered = context.read?.(expression.role, expression.path);
      if (!Array.isArray(remembered)) return 'unknown';
      const outcomes = (remembered as Record<string, unknown>[]).map(unlock =>
        evaluate(expression.where, { ...context, ...(expression.later && { event: {} }), unlock }),
      );
      if (outcomes.includes(true)) return true;
      return outcomes.includes('unknown') ? 'unknown' : false;
    }
    case 'opaque':
      return 'unknown';
  }
}
