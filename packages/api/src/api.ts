import type { MachineDefinition, Expression, Operand, Ruleset } from './definition';
import type { Surroundings } from './active';
import type { Basis } from './blocks';
import type { EvaluationContext, Truth } from './expressions';
import type { Formula } from './formula';
import type { Known } from './formulas';
import type { GameSystem } from './game-system';
import type { Ruling } from './outside';
import type { Abilities, Answer, Rule } from './rules';
import type { Observation, Run } from './runtime';
import type { Localize } from './text';
import type { QuestionEntry, Vocabulary } from './vocabulary';

/**
 * What Visualizer does with charts, rules and formulas, for a module to do the same. All of it goes by what is loaded, so a module has to
 * use it from here and not bring a copy.
 */
export interface Shared {
  /**
   * Start a run of a chart.
   * @param id - The ID of the chart, one of the definitions
   * @param participants - Who is in each role
   * @param surroundings - What the engine works with
   * @returns The run
   */
  startRun: (
    id: MachineDefinition['id'],
    participants: Readonly<Record<string, string[]>>,
    surroundings: Surroundings,
  ) => Run;
  /** Let a run react to something that happened. */
  advance: (run: Run, observation: Observation, surroundings: Surroundings) => Run;
  /** Lower what a run counts to what is known to be left at most, by the path of the value. */
  correct: (run: Run, most: Readonly<Record<string, number>>, surroundings: Surroundings) => Run;
  /** Evaluate a condition. */
  evaluate: (expression: Expression, context: EvaluationContext) => Truth;
  /** Read the value of an operand. */
  readOperand: (operand: Operand, context: EvaluationContext) => unknown;
  /** Combine the answers that rules give to a question. */
  combine: (question: QuestionEntry, rules: readonly Rule[], terms: Vocabulary, context?: EvaluationContext) => Answer;
  /** Ask the rules in force a question of the vocabulary. */
  ask: (
    ruleset: Ruleset,
    question: string,
    asked: { about: string; abilities: Abilities; context?: EvaluationContext },
  ) => Answer;
  /** Find the rules of an edition of the game. Those in force, like the next two, if `basis` is left out. */
  rulesOf: (ruleset: Ruleset, basis?: Basis) => readonly Rule[];
  /** Find a formula of an edition of the game. */
  formulaOf: (ruleset: Ruleset | undefined, id: string, basis?: Basis) => Known | undefined;
  /** Find the vocabulary of an edition of the game. */
  vocabularyOf: (id: string | undefined, basis?: Basis) => Vocabulary | undefined;
  /** Put a formula into words. With `read`, they give the values too. */
  describeFormula: (
    formula: Formula,
    options: { text: Localize; terms: Vocabulary | undefined; read?: (id: string) => unknown },
  ) => string;
  /** Find what a GM decided about the use of an item outside combat, for that item alone. */
  ownRuling: (item: unknown) => Ruling | undefined;
}

/** What Visualizer offers to other modules. It is not stable yet: anything can change with its version. */
export interface VisualizerApi extends Shared {
  /** Goes up with every change that modules have to be adapted to. */
  readonly version: number;
  /**
   * Register what a module describes of a game system. It is used once the module sends the hook
   * `mondarth-visualizer.moduleReady`, with its ID. To change something, register it again, and send the hook again.
   * @param module - The ID of the module
   * @param system - What it describes
   */
  registerSystem: (module: string, system: GameSystem) => void;
  /**
   * Make an entry that opens the diagrams of an item, for a menu that Visualizer does not know of.
   * @param document - What the menu is for
   * @returns The entry, or `undefined` if there are no charts of it, or the user may not see them
   */
  itemMenuEntry: (document: unknown) => MenuEntry | undefined;
}

/** An entry for a menu of Foundry's. */
export interface MenuEntry {
  icon: string;
  label: string;
  onClick: () => void;
}
