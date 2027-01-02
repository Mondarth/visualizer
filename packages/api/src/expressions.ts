import type { Basis } from './blocks';
import type { Expression, Operand, Role, Ruleset } from './definition';

/** The outcome of a condition. What cannot be determined is `unknown`, never assumed. */
export type Truth = boolean | 'unknown';

/** What an expression can read. Anything missing, or read as `undefined`, makes the outcome `unknown`. */
export interface EvaluationContext {
  /** Whose formulas and values count. */
  ruleset?: Ruleset;
  /** With which change sets. Those in force, if left out. */
  basis?: Basis;
  event?: Record<string, unknown>;
  unlock?: Record<string, unknown>;
  read?: (role: Role, path: string) => unknown;
  hasStatus?: (role: Role, status: string) => boolean | undefined;
}

/**
 * Every property of an event that an expression reads.
 * @param expression - The expression, with any nested in it
 * @param of - Which event: the present one, or an earlier one. Either, if left out
 * @returns The IDs of the properties, possibly repeated
 */
export function expressionProperties(expression: Expression, of?: 'event' | 'unlock'): string[] {
  const read = (operand: Operand): string[] => {
    if ('event' in operand) return of === 'unlock' ? [] : [operand.event];
    return 'unlock' in operand && of !== 'event' ? [operand.unlock] : [];
  };
  switch (expression.op) {
    case 'all':
    case 'any':
      return expression.of.flatMap(part => expressionProperties(part, of));
    case 'not':
      return expressionProperties(expression.of, of);
    case 'compare':
      return [...read(expression.left), ...read(expression.right)];
    case 'includes':
      return [...read(expression.list), ...read(expression.value)];
    case 'recalled':
      return expressionProperties(expression.where, of);
    default:
      return [];
  }
}
