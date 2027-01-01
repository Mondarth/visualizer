import type { Expression, Operand, Provenance, Ruleset } from './definition';
import type { EvaluationContext } from './evaluate';
import { evaluate, readOperand } from './evaluate';
import { expressionProperties } from './validate';
import type { QuestionEntry, Vocabulary } from './vocabulary';
import { vocabularyOf } from './vocabulary';

/*
 * Rules answer the questions of a vocabulary, such as what an attack costs. A rule never says when it is asked: that is up to
 * charts, and to whatever works out what was seen.
 */

/** What decides which rules an actor has. */
export interface Abilities {
  /** The identifiers of its features. */
  features: ReadonlySet<string>;
  /** What it can do besides, in the terms of the vocabulary. Nothing is ruled out, if left out. */
  capabilities?: ReadonlySet<string> | undefined;
}

/** Who has a rule. Everybody, if it is empty. */
export interface Scope {
  /** The identifier of the feature that brings it. */
  feature?: string;
  /** The capability that it is of no use without. */
  needs?: string;
}

export interface Rule {
  id: string;
  label: string;
  /** What it is about, such as one way to attack. */
  about: readonly string[];
  scope?: Scope;
  /** What it applies to. */
  when?: Expression;
  /** An earlier event that it depends on: `when` reads that one, and `answering` says how questions about it were answered. */
  unlockedBy?: { when: Expression; answering?: Readonly<Record<string, string | number | boolean>> };
  /** Present if whoever has it chooses each time whether to use it. */
  optional?: { limit?: 'turn' };
  /** Its answers, by the ID of the question. They come together: nobody can have one without the others. */
  gives: Readonly<Record<string, Operand>>;
  provenance: Provenance;
}

/** An answer, and how it was reached. */
export interface Answer {
  /** Nothing, if it is not known. */
  value: unknown;
  /** The rules that gave it. None, if it is what holds without any. */
  from: Rule[];
}

/**
 * Work out whether an actor can use a rule.
 * @param scope - Who has it
 * @param abilities - What the actor has
 * @returns Whether it can
 */
export function isWithin(scope: Scope | undefined, abilities: Abilities): boolean {
  const { feature, needs } = scope ?? {};
  const { features, capabilities } = abilities;
  if (feature !== undefined && !features.has(feature)) return false;
  return needs === undefined || capabilities === undefined || capabilities.has(needs);
}

/**
 * Tell how specific a rule is. What it is chosen for comes first, and then whatever alters something that another rule brings.
 * @param rule - The rule
 * @param questions - The questions of the vocabulary
 * @returns A number, higher if it is more specific
 */
function specificity(rule: Rule, questions: readonly QuestionEntry[]): number {
  const { scope = {}, optional, gives } = rule;
  const brings = questions.some(question => question.combine === 'all' && question.id in gives);
  const conditions = [scope.feature, scope.needs, rule.when].filter(condition => condition !== undefined).length;
  return (optional ? 100 : 0) + (brings ? 0 : 10) + conditions;
}

/**
 * Combine the answers that rules give to a question. Whether the rules apply has to be settled before.
 * @param question - The question
 * @param rules - The rules that apply
 * @param terms - The vocabulary
 * @param context - What their answers can read
 * @returns The answer
 */
export function combine(
  question: QuestionEntry,
  rules: readonly Rule[],
  terms: Vocabulary,
  context: EvaluationContext = {},
): Answer {
  const { id } = question;
  const answers = rules.flatMap(rule => {
    const operand = rule.gives[id];
    return operand ? [{ rule, value: readOperand(operand, { ruleset: terms.id, ...context }) }] : [];
  });
  const from = answers.map(({ rule }) => rule);
  const values = answers.map(({ value }) => value);
  if (question.combine === 'all') return { value: values, from };
  if (answers.length === 0) return { value: question.otherwise, from };

  if (question.combine === 'mostSpecific') {
    const ranks = from.map(rule => specificity(rule, terms.questions ?? []));
    const best = answers.filter((_answer, index) => ranks[index] === Math.max(...ranks));
    const [first] = best;
    const agree = best.every(({ value }) => value === first?.value);
    return { value: agree ? first?.value : undefined, from: best.map(({ rule }) => rule) };
  }
  const numbers = values.filter(value => typeof value === 'number');
  if (numbers.length < values.length) return { value: undefined, from };
  if (question.combine === 'sum') return { value: numbers.reduce((sum, number) => sum + number, 0), from };
  const highest = Math.max(...numbers);
  return { value: highest, from: answers.filter(({ value }) => value === highest).map(({ rule }) => rule) };
}

/**
 * Ask a question.
 * @param ruleset - Whose rules answer it
 * @param question - The ID of the question
 * @param asked - What it is asked about
 * @param asked.about - What the rules have to be about
 * @param asked.abilities - What the actor has
 * @param asked.context - What conditions and answers can read
 * @returns The answer. It is not known if that depends on something unknown
 */
export function ask(
  ruleset: Ruleset,
  question: string,
  { about, abilities, context = {} }: { about: string; abilities: Abilities; context?: EvaluationContext },
): Answer {
  const terms = vocabularyOf(ruleset);
  const entry = terms?.questions?.find(({ id }) => id === question);
  if (!terms || !entry) return { value: undefined, from: [] };
  const possible = rulesOf(ruleset).flatMap(rule => {
    if (!(question in rule.gives) || !rule.about.includes(about) || !isWithin(rule.scope, abilities)) return [];
    const applies = rule.when ? evaluate(rule.when, { ruleset, ...context }) : true;
    return applies === false ? [] : [{ rule, applies }];
  });
  const unsure = possible.filter(({ applies }) => applies === 'unknown').map(({ rule }) => rule);
  if (unsure.length > 0) return { value: undefined, from: unsure };
  return combine(
    entry,
    possible.map(({ rule }) => rule),
    terms,
    context,
  );
}

/**
 * Check rules for what leads nowhere, or contradicts itself.
 * @param rules - The rules
 * @param terms - The vocabulary
 * @returns A description of each problem, empty if there are none
 */
function check(rules: readonly Rule[], terms: Vocabulary): string[] {
  const { questions = [], capabilities = [], properties } = terms;
  const problems: string[] = [];
  for (const [index, rule] of rules.entries()) {
    const { id, scope, unlockedBy, gives } = rule;
    if (rules.findIndex(other => other.id === id) !== index) problems.push(`${id} is there twice`);
    if (scope?.needs !== undefined && !capabilities.includes(scope.needs)) {
      problems.push(`${id} needs unknown capability ${scope.needs}`);
    }
    const read = [rule.when, unlockedBy?.when].flatMap(condition => (condition ? expressionProperties(condition) : []));
    for (const property of new Set(read)) {
      if (!properties.some(entry => entry.id === property)) problems.push(`${id} reads unknown property ${property}`);
    }
    for (const question of Object.keys(unlockedBy?.answering ?? {})) {
      if (!questions.some(entry => entry.id === question)) problems.push(`${id} asks unknown question ${question}`);
    }
    for (const [question, operand] of Object.entries(gives)) {
      const entry = questions.find(one => one.id === question);
      if (!entry) {
        problems.push(`${id} answers unknown question ${question}`);
        continue;
      }
      if (entry.among && 'value' in operand && !entry.among.includes(operand.value)) {
        problems.push(`${id} gives unknown answer ${operand.value} to ${question}`);
      }
      if (entry.combine !== 'mostSpecific') continue;
      const rival = rules.slice(0, index).find(other => {
        const answer = other.gives[question];
        return (
          answer &&
          other.about.some(subject => rule.about.includes(subject)) &&
          specificity(other, questions) === specificity(rule, questions) &&
          JSON.stringify(answer) !== JSON.stringify(operand)
        );
      });
      if (rival) problems.push(`${rival.id} and ${id} answer ${question} equally specifically`);
    }
  }
  return problems;
}

const known = new Map<Ruleset, readonly Rule[]>();

/**
 * Make the rules of a game system known.
 * @param ruleset - The ID of its vocabulary, which has to be known
 * @param rules - The rules. They replace those known before
 * @throws {Error} If they refer to what the vocabulary does not have, or contradict each other
 */
export function registerRules(ruleset: Ruleset, rules: readonly Rule[]): void {
  const terms = vocabularyOf(ruleset);
  const problems = terms ? check(rules, terms) : ['there is no vocabulary'];
  if (problems.length > 0) throw new Error(`Rules of ${ruleset}: ${problems.join('; ')}`);
  known.set(ruleset, rules);
}

/**
 * Forget the rules of a game system.
 * @param ruleset - The ID of its vocabulary
 */
export function forgetRules(ruleset: Ruleset): void {
  known.delete(ruleset);
}

/**
 * Find the rules of a game system.
 * @param ruleset - The ID of its vocabulary
 * @returns The rules, none if nobody described them
 */
export const rulesOf = (ruleset: Ruleset): readonly Rule[] => known.get(ruleset) ?? [];
