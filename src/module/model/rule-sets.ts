import type { Budget } from './definitions/vocabulary-5e';

/*
 * House rules come in sets that a GM turns on and off as a whole. A set holds only what differs from the charts, rules, formulas
 * and vocabulary of the game system. It is plain data, whoever made it.
 */

/** Changes how many of a budget there are. Only the Reaction's chart can count further than one so far. */
export interface AmountChange {
  block: 'vocabulary';
  table: 'budgets';
  /** The ID of the budget. */
  id: Extract<Budget, 'reaction'>;
  amount: number;
}

/** Something that a set changes. */
export type RuleChange = AmountChange;

/** House rules that belong together. */
export interface RuleSet {
  id: string;
  /** What it is called. Text, or a localization key. */
  label: string;
  /** What it does, for a person. Text, or a localization key. */
  hint: string;
  /** The ID of the game system that it changes. It cannot be used with another. */
  system: string;
  /** What it came with, such as the ID of a module. */
  source: string;
  changes: readonly RuleChange[];
}

/** How many of a budget there are under house rules, and the set that says so. */
export interface ChangedAmount {
  amount: number;
  set: RuleSet;
}

/**
 * Find how many of each budget there are under house rules.
 * @param sets - The sets that are on. The first that changes something decides it
 * @returns What they change, by the ID of the budget
 */
export function amountsUnder(sets: readonly RuleSet[]): Partial<Record<Budget, ChangedAmount>> {
  const found: Partial<Record<Budget, ChangedAmount>> = {};
  for (const set of sets) for (const { id, amount } of set.changes) found[id] ??= { amount, set };
  return found;
}
