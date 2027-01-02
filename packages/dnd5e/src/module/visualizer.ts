import type { Shared } from '@mondarth/visualizer-api';

/*
 * What Visualizer offers, under the names that it has there. It can only be used once Visualizer is ready, so nothing here may be called
 * while the code loads.
 */

let offered: Shared | undefined;

/**
 * Note what Visualizer offers. To be called once it is ready, before anything else.
 * @param api - What it offers
 */
export function connect(api: Shared): void {
  offered = api;
}

/**
 * Find what Visualizer offers.
 * @returns It
 * @throws {Error} If Visualizer is not ready yet
 */
function visualizer(): Shared {
  if (!offered) throw new Error('Visualizer is not ready yet');
  return offered;
}

export const startRun: Shared['startRun'] = (...given) => visualizer().startRun(...given);
export const advance: Shared['advance'] = (...given) => visualizer().advance(...given);
export const correct: Shared['correct'] = (...given) => visualizer().correct(...given);
export const evaluate: Shared['evaluate'] = (...given) => visualizer().evaluate(...given);
export const readOperand: Shared['readOperand'] = (...given) => visualizer().readOperand(...given);
export const combine: Shared['combine'] = (...given) => visualizer().combine(...given);
export const rulesOf: Shared['rulesOf'] = (...given) => visualizer().rulesOf(...given);
export const formulaOf: Shared['formulaOf'] = (...given) => visualizer().formulaOf(...given);
export const vocabularyOf: Shared['vocabularyOf'] = (...given) => visualizer().vocabularyOf(...given);
export const describeFormula: Shared['describeFormula'] = (...given) => visualizer().describeFormula(...given);
export const activeRuleSets: Shared['activeRuleSets'] = (...given) => visualizer().activeRuleSets(...given);
export const ownRuling: Shared['ownRuling'] = (...given) => visualizer().ownRuling(...given);
