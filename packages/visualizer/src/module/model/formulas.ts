import type { Provenance, Ruleset } from './definition';
import type { Formula } from './formula';
import { parseFormula, valuesIn } from './formula';
import { vocabularyOf } from './vocabulary';

/** How much something is, by the rules. Charts and comparisons refer to it by ID, so that it is written down once. */
export interface FormulaEntry {
  id: string;
  /** Such as `max(10, floor(@damage / 2))`. */
  formula: string;
  provenance: Provenance;
}

type Known = FormulaEntry & { parts: Formula };

const known = new Map<Ruleset, ReadonlyMap<string, Known>>();

/**
 * Make the formulas of a game system known.
 * @param ruleset - The ID of its vocabulary, which has to be known
 * @param entries - The formulas. They replace those known before
 * @throws {Error} If one cannot be read, or reads a value that the vocabulary does not have
 */
export function registerFormulas(ruleset: Ruleset, entries: readonly FormulaEntry[]): void {
  const values = vocabularyOf(ruleset)?.values ?? [];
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
  known.set(ruleset, formulas);
}

/**
 * Forget the formulas of a game system.
 * @param ruleset - The ID of its vocabulary
 */
export function forgetFormulas(ruleset: Ruleset): void {
  known.delete(ruleset);
}

/**
 * Find a formula.
 * @param ruleset - The ID of the vocabulary
 * @param id - The ID of the formula
 * @returns The formula with its parts, or `undefined` if there is none
 */
export const formulaOf = (ruleset: Ruleset | undefined, id: string): Known | undefined =>
  known.get(ruleset ?? '')?.get(id);
