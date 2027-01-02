import type { FormulaEntry } from '@mondarth/visualizer-api';

/** The DC of the save to keep Concentration after damage. */
export const CONCENTRATION_DC = 'concentration.dc';

/** The formulas of the 2024 rules. */
export const formulas2024: readonly FormulaEntry[] = [
  {
    id: CONCENTRATION_DC,
    formula: 'min(30, max(10, floor(@damage / 2)))',
    provenance: { origin: 'rules', ref: 'XPHB, Concentration' },
  },
];

/** The formulas of the 2014 rules, which do not limit the DC. */
export const formulas2014: readonly FormulaEntry[] = [
  {
    id: CONCENTRATION_DC,
    formula: 'max(10, floor(@damage / 2))',
    provenance: { origin: 'rules', ref: 'PHB, Concentration' },
  },
];
