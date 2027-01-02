import type { Shared } from '@mondarth/visualizer-api';
import { describeFormula } from '@module/diagram/describe-formula';
import { advance, correct, startRun } from '@module/engine/run';
import { evaluate, readOperand } from '@module/model/evaluate';
import { formulaOf } from '@module/model/formulas';
import { ask, combine, rulesOf } from '@module/model/rules';
import { vocabularyOf } from '@module/model/vocabulary';
import { ownRuling } from '@module/outside/settings';

/** What modules can do with charts, rules and formulas, in the way that Visualizer does. */
export const shared: Shared = {
  startRun,
  advance,
  correct,
  evaluate,
  readOperand,
  combine,
  ask,
  rulesOf,
  formulaOf,
  vocabularyOf,
  describeFormula,
  ownRuling,
};
