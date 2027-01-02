import type { Basis, Blocks, RuleSet } from '@mondarth/visualizer-api';
import { blocksUnder } from '@mondarth/visualizer-api';
import { forgetFormulas, registerFormulas } from './formulas';
import { forgetRules, registerRules } from './rules';
import { forgetVocabulary, registerVocabulary } from './vocabulary';

/** What is registered now. */
const registered: Record<Basis, readonly Blocks[]> = { expected: [], inForce: [] };

const add = (all: readonly Blocks[], basis: Basis): void => {
  for (const { vocabulary, formulas = [], rules = [] } of all) {
    registerVocabulary(vocabulary, basis);
    registerFormulas(vocabulary.id, formulas, basis);
    registerRules(vocabulary.id, rules, basis);
  }
};

const remove = (all: readonly Blocks[], basis: Basis): void => {
  for (const { vocabulary } of all) {
    forgetVocabulary(vocabulary.id, basis);
    forgetFormulas(vocabulary.id, basis);
    forgetRules(vocabulary.id, basis);
  }
};

/**
 * Put blocks in the place of those registered, as a whole.
 * @param blocks - The new ones
 * @param basis - Which change sets they are with
 * @throws {Error} If something is wrong with the new ones. Then the former are still there, and nothing of the new ones is
 */
function replace(blocks: readonly Blocks[], basis: Basis): void {
  const former = registered[basis];
  remove(former, basis);
  try {
    add(blocks, basis);
  } catch (error) {
    remove(blocks, basis);
    add(former, basis);
    throw error;
  }
  registered[basis] = blocks;
}

/** What comes of putting change sets in force. */
export interface Applied {
  /** The sets in force, the one that decides first. */
  sets: RuleSet[];
  /** Those that do not fit, with what is wrong. Nothing of them is in force. */
  unfit: { set: RuleSet; error: unknown }[];
}

/**
 * Describe a game system by blocks, with change sets, in the place of what was there before.
 * @param blocks - The blocks as the game system has them
 * @param sets - The sets that are on, the one that decides first. Homebrew decides before corrections
 * @returns Which sets are in force
 * @throws {Error} If something is wrong with the blocks themselves. Then what was there before stays
 */
export function putInForce(blocks: readonly Blocks[], sets: readonly RuleSet[] = []): Applied {
  replace(blocks, 'expected');
  replace(blocks, 'inForce');
  const corrections = sets.filter(({ kind }) => kind === 'correction');
  const homebrew = sets.filter(({ kind }) => kind === 'homebrew');
  const unfit: Applied['unfit'] = [];
  const apply = (set: RuleSet, basis: Basis): void => {
    replace(blocksUnder(registered[basis], set), basis);
  };
  // From the last to the first, so that the first decides.
  const fitting = [...homebrew, ...corrections].toReversed().filter(set => {
    try {
      if (set.kind === 'correction') apply(set, 'expected');
      apply(set, 'inForce');
      return true;
    } catch (error) {
      unfit.push({ set, error });
      return false;
    }
  });
  return { sets: fitting.toReversed(), unfit };
}
