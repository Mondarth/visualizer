import type { FormulaEntry } from './formulas';
import type { Rule } from './rules';
import type { Vocabulary } from './vocabulary';

/**
 * Which change sets the blocks are with:
 * - `inForce`: all that are on, which is what play goes by
 * - `expected`: corrections only, which is what comparisons go by, as homebrew differs from the game system on purpose
 */
export type Basis = 'inForce' | 'expected';

/** What describes one edition of a game, besides its charts. */
export interface Blocks {
  vocabulary: Vocabulary;
  formulas?: readonly FormulaEntry[];
  rules?: readonly Rule[];
}
