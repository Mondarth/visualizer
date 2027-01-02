import type { ActivationEntry, BudgetEntry, Vocabulary } from '@mondarth/visualizer-api';
import { vocabularyOf } from '@dnd5e/visualizer';
import type { Budget } from './needs-5e';
import { needs5e } from './needs-5e';
import { blocks5e } from './sets-5e';

/*
 * Reads what D&D 5e has names for. What dnd5e defines, such as conditions and damage types, is read from dnd5e and not repeated
 * there. Activations, resources and properties have dnd5e's IDs.
 */

/** The vocabulary of the 2024 rules, without any change set. */
export const { vocabulary: dnd5e2024 } = blocks5e[0];

const isBudget = (entry: BudgetEntry): entry is BudgetEntry & { id: Budget } =>
  (needs5e.budgets as readonly string[]).includes(entry.id);

/** The budgets of the 2024 rules, without any change set. */
export const budgets5e = dnd5e2024.budgets.filter(isBudget);

/**
 * Make something for each budget.
 * @param make - Makes it
 * @returns What was made, by the ID of the budget
 */
export const eachBudget = <T>(make: (budget: Budget, amount: number) => T): Record<Budget, T> =>
  Object.fromEntries(budgets5e.map(({ id, amount }) => [id, make(id, amount)])) as Record<Budget, T>;

type Activation = ActivationEntry & { pays?: Budget; paysElsewhere?: Budget; paysEachTurn?: Budget };

/**
 * Find the vocabulary that play goes by, with what change sets make of it. Visualizer has to be ready.
 * @returns The vocabulary
 */
export const termsInForce = (): Vocabulary => vocabularyOf('2024') ?? dnd5e2024;

/**
 * Find how many of each budget there are, with what change sets make of it.
 * @returns The amounts
 */
export function amountsInForce(): Record<Budget, number> {
  const { budgets } = termsInForce();
  return eachBudget((budget, usual) => budgets.find(({ id }) => id === budget)?.amount ?? usual);
}

// Change sets cannot name a budget that there is not, which is checked as they are applied.
const activationIn = (terms: Vocabulary, activation: string | null | undefined): Activation | undefined =>
  terms.activations.find(({ id }) => id === activation) as Activation | undefined;

/**
 * Find the budget that an activation takes one of.
 * @param activation - The ID of the activation
 * @param ownTurn - Whether it is used in one's own turn
 * @returns The budget, or `undefined` if it takes none, or takes one on every turn
 */
export function budgetFor(activation: string | null | undefined, ownTurn = true): Budget | undefined {
  const entry = activationIn(termsInForce(), activation);
  return ownTurn ? entry?.pays : (entry?.paysElsewhere ?? entry?.pays);
}

/**
 * Find the budget that an activation takes one of on every turn that it lasts.
 * @param activation - The ID of the activation
 * @returns The budget, or `undefined` if it does not last for several turns
 */
export const budgetEachTurn = (activation: string | null | undefined): Budget | undefined =>
  activationIn(termsInForce(), activation)?.paysEachTurn;

/**
 * Find the activations that take one of a budget in the game system. Charts are written with these, so what is followed on them has
 * to be put in the same terms, whatever change sets make of it.
 * @param budget - The budget
 * @returns The IDs of the activations
 */
export const activationsFor = (budget: Budget): string[] =>
  dnd5e2024.activations.filter(({ pays }) => pays === budget).map(({ id }) => id);
