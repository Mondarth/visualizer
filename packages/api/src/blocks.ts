import type { FormulaEntry } from './formulas';
import type { Rule } from './rules';
import type { Vocabulary } from './vocabulary';

/** What describes one edition of a game, besides its charts. */
export interface Blocks {
  vocabulary: Vocabulary;
  formulas?: readonly FormulaEntry[];
  rules?: readonly Rule[];
}
