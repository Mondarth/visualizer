import type { Provenance } from './definition';
import type { Formula } from './formula';

/** How much something is, by the rules. Charts and comparisons refer to it by ID, so that it is written down once. */
export interface FormulaEntry {
  id: string;
  /** Such as `max(10, floor(@damage / 2))`. */
  formula: string;
  provenance: Provenance;
}

export type Known = FormulaEntry & { parts: Formula };
