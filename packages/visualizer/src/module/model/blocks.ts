import type { FormulaEntry } from './formulas';
import { forgetFormulas, registerFormulas } from './formulas';
import type { Rule } from './rules';
import { forgetRules, registerRules } from './rules';
import type { Vocabulary } from './vocabulary';
import { forgetVocabulary, registerVocabulary } from './vocabulary';

/** What describes one edition of a game, besides its charts. */
export interface Blocks {
  vocabulary: Vocabulary;
  formulas?: readonly FormulaEntry[];
  rules?: readonly Rule[];
}

const add = (all: readonly Blocks[]): void => {
  for (const { vocabulary, formulas = [], rules = [] } of all) {
    registerVocabulary(vocabulary);
    registerFormulas(vocabulary.id, formulas);
    registerRules(vocabulary.id, rules);
  }
};

const remove = (all: readonly Blocks[]): void => {
  for (const { vocabulary } of all) {
    forgetVocabulary(vocabulary.id);
    forgetFormulas(vocabulary.id);
    forgetRules(vocabulary.id);
  }
};

/**
 * Put blocks in the place of others, as a whole.
 * @param blocks - The new ones
 * @param former - Those that they replace
 * @throws {Error} If something is wrong with the new ones. Then the former are still there, and nothing of the new ones is
 */
export function replaceBlocks(blocks: readonly Blocks[], former: readonly Blocks[] = []): void {
  remove(former);
  try {
    add(blocks);
  } catch (error) {
    remove(blocks);
    add(former);
    throw error;
  }
}
