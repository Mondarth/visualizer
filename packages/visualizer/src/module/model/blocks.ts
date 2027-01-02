import type { Basis, Blocks, Needs, RuleSet } from '@mondarth/visualizer-api';
import { blocksUnder, missingFrom } from '@mondarth/visualizer-api';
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
 * @param needs - What the code of the game system's module relies on
 * @throws {Error} If something is wrong with the new ones, or missing. Then the former are still there, and nothing of the new ones is
 */
function replace(blocks: readonly Blocks[], basis: Basis, needs: Needs): void {
  const missing = missingFrom(blocks, needs);
  if (missing.length > 0) throw new Error(missing.join('; '));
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
 * @param needs - What the code of the game system's module relies on. A set that takes any of it away does not fit
 * @returns Which sets are in force
 * @throws {Error} If something is wrong with the blocks themselves. Then what was there before stays
 */
export function putInForce(blocks: readonly Blocks[], sets: readonly RuleSet[] = [], needs: Needs = {}): Applied {
  replace(blocks, 'expected', needs);
  replace(blocks, 'inForce', needs);
  const corrections = sets.filter(({ kind }) => kind === 'correction');
  const homebrew = sets.filter(({ kind }) => kind === 'homebrew');
  const unfit: Applied['unfit'] = [];
  const apply = (set: RuleSet, basis: Basis): void => {
    replace(blocksUnder(registered[basis], set), basis, needs);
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
