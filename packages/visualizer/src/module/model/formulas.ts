import type { Basis, FormulaEntry, Known, Ruleset } from '@mondarth/visualizer-api';
import { parseFormula, valuesIn } from '@mondarth/visualizer-api';
import { Registry } from './registry';
import { vocabularyOf } from './vocabulary';

const known = new Registry<ReadonlyMap<string, Known>>();

/**
 * Make the formulas of a game system known.
 * @param ruleset - The ID of its vocabulary, which has to be known
 * @param entries - The formulas. They replace those known before
 * @param basis - Which change sets they are with
 * @throws {Error} If one cannot be read, or reads a value that the vocabulary does not have
 */
export function registerFormulas(ruleset: Ruleset, entries: readonly FormulaEntry[], basis: Basis = 'inForce'): void {
  const values = vocabularyOf(ruleset, basis)?.values ?? [];
  const problems: string[] = [];
  const formulas = new Map<string, Known>();
  for (const entry of entries) {
    const { id, formula } = entry;
    const parts = parseFormula(formula);
    if (formulas.has(id)) problems.push(`${id} is there twice`);
    if (!parts) {
      problems.push(`${id} cannot be read`);
      continue;
    }
    for (const value of valuesIn(parts)) {
      if (!values.some(one => one.id === value)) problems.push(`${id} reads unknown value ${value}`);
    }
    formulas.set(id, { ...entry, parts });
  }
  if (problems.length > 0) throw new Error(`Formulas of ${ruleset}: ${problems.join('; ')}`);
  known.set(ruleset, formulas, basis);
}

/**
 * Forget the formulas of a game system.
 * @param ruleset - The ID of its vocabulary
 * @param basis - Which change sets they are with
 */
export function forgetFormulas(ruleset: Ruleset, basis: Basis): void {
  known.delete(ruleset, basis);
}

/**
 * Find a formula.
 * @param ruleset - The ID of the vocabulary
 * @param id - The ID of the formula
 * @param basis - Which change sets it is with. Those in force, if left out
 * @returns The formula with its parts, or `undefined` if there is none
 */
export const formulaOf = (ruleset: Ruleset | undefined, id: string, basis?: Basis): Known | undefined =>
  known.get(ruleset, basis)?.get(id);
