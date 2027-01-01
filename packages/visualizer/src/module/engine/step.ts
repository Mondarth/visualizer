import type { Expression, MachineNode, Operation, Role, Transition } from '@module/model/definition';
import type { EvaluationContext, Truth } from '@module/model/evaluate';
import { evaluate, readOperand } from '@module/model/evaluate';
import type { Configuration } from '@module/model/runtime';
import { valueKey } from '@module/model/values';
import { budgetIn, vocabularyOf } from '@module/model/vocabulary';
import type { Chart } from './chart';

/*
 * How a machine gets from one configuration to the next, by UML's rules: inner states come first, regions go on side by
 * side, and whatever needs no event happens at once. Where a guard is unknown, both ways are followed.
 */

/** How many ways a machine can stand are kept. */
const MOST = 64;

/** Where a value that the machine keeps count of itself is found. Others belong to the actor, and are not touched. */
const OWN = 'turn.';

type Start = Extract<Operation, { do: 'start' }>;

/** A configuration, and how it was reached in this step. */
export interface Outcome extends Configuration {
  /** The IDs of the transitions taken. */
  taken: string[];
  starts: Start[];
}

/** What can come of a step. */
export interface Outcomes {
  outcomes: Outcome[];
  /** Whether there were too many to keep. */
  incomplete: boolean;
}

/**
 * Let a machine's own values take part in evaluating.
 * @param context - What can be read otherwise
 * @param values - The machine's own values
 * @returns What can be read with them
 */
function withValues(context: EvaluationContext, values: Record<string, unknown>): EvaluationContext {
  return {
    ...context,
    read: (role, path) =>
      path.startsWith(OWN) ? (values[valueKey(role, path)] ?? undefined) : context.read?.(role, path),
  };
}

/**
 * Find the count that spending takes from. A budget is counted under a path of its own, by machines that keep count of it.
 * @param operation - What spends
 * @param context - What can be read, the machine's own values included
 * @returns The path
 */
function countOf(operation: Extract<Operation, { do: 'spend' }>, context: EvaluationContext): string {
  const { role, resource } = operation;
  const counter = budgetIn(vocabularyOf(context.ruleset), resource)?.counter;
  return counter !== undefined && context.read?.(role, counter) !== undefined ? counter : resource;
}

/**
 * Tell whether a machine has what a transition spends. Only what it counts itself can be lacking.
 * @param transition - The transition
 * @param context - What can be read, the machine's own values included
 * @returns Whether it does
 */
function canAfford(transition: Transition, context: EvaluationContext): boolean {
  const { operations = [] } = transition;
  const left = new Map<string, number>();
  const keyTo = (role: Role, path: string): string => valueKey(role, path);
  for (const operation of operations) {
    // What is set on the way is spent of, whatever was left before.
    if (operation.do === 'change') {
      const value = operation.mode === 'override' ? readOperand(operation.value, context) : undefined;
      left.set(keyTo(operation.role, operation.path), typeof value === 'number' ? value : Infinity);
    }
    if (operation.do !== 'spend') continue;
    const path = countOf(operation, context);
    const key = keyTo(operation.role, path);
    const before = left.get(key) ?? (path.startsWith(OWN) ? context.read?.(operation.role, path) : undefined);
    const amount = readOperand(operation.amount, context);
    if (typeof before !== 'number' || typeof amount !== 'number') continue;
    if (before < amount) return false;
    left.set(key, before - amount);
  }
  return true;
}

/**
 * Carry out an operation, as far as it is about the machine itself.
 * @param operation - The operation
 * @param outcome - What it is carried out on
 * @param context - What can be read
 */
function perform(operation: Operation, outcome: Outcome, context: EvaluationContext): void {
  if (operation.do === 'start') {
    outcome.starts.push(operation);
    return;
  }
  if (operation.do === 'remember' || operation.do === 'forget') {
    recall(operation, outcome, context);
    return;
  }
  if (operation.do !== 'spend' && operation.do !== 'change') return;
  const path = operation.do === 'spend' ? countOf(operation, withValues(context, outcome.values)) : operation.path;
  if (!path.startsWith(OWN)) return;

  const operand = operation.do === 'spend' ? operation.amount : operation.value;
  const key = valueKey(operation.role, path);
  const before = outcome.values[key];
  const amount = readOperand(operand, withValues(context, outcome.values));
  const mode = operation.do === 'spend' ? 'spend' : operation.mode;
  const calculate = (): unknown => {
    if (mode === 'override') return amount ?? null;
    if (typeof before !== 'number' || typeof amount !== 'number') return null;
    switch (mode) {
      case 'spend':
        return before - amount;
      case 'add':
        return before + amount;
      case 'multiply':
        return before * amount;
      case 'upgrade':
        return Math.max(before, amount);
      case 'downgrade':
        return Math.min(before, amount);
    }
  };
  outcome.values = { ...outcome.values, [key]: calculate() };
}

/**
 * Note an event for later, or forget all that were noted.
 * @param operation - Which of the two
 * @param outcome - What it is carried out on
 * @param context - What can be read
 */
function recall(
  operation: Extract<Operation, { do: 'remember' | 'forget' }>,
  outcome: Outcome,
  context: EvaluationContext,
): void {
  const { event = {} } = context;
  const key = valueKey(operation.role, operation.path);
  const before = outcome.values[key];
  const known = operation.do === 'remember' && Array.isArray(before) ? (before as unknown[]) : [];
  const added =
    operation.do === 'remember'
      ? [Object.fromEntries(operation.properties.flatMap(id => (event[id] === undefined ? [] : [[id, event[id]]])))]
      : [];
  // Two that are alike tell no more than one.
  const distinct = new Map([...known, ...added].map(noted => [JSON.stringify(noted), noted]));
  outcome.values = { ...outcome.values, [key]: [...distinct.values()] };
}

/**
 * Enter a node, and where what is in it begins.
 * @param chart - The chart
 * @param node - The node
 * @param outcome - What enters it
 * @param context - What can be read
 */
function enter(chart: Chart, node: MachineNode, outcome: Outcome, context: EvaluationContext): void {
  outcome.active.push(node.id);
  for (const operation of node.entry ?? []) perform(operation, outcome, context);
  for (const child of chart.children(node.id)) {
    if (child.type === 'initial' || child.type === 'region') enter(chart, child, outcome, context);
  }
}

/**
 * Take a transition: leave what it leads out of, and enter what it leads into.
 * @param chart - The chart
 * @param transition - The transition
 * @param before - Where the machine stands
 * @param context - What can be read
 * @returns Where it stands then
 */
function take(chart: Chart, transition: Transition, before: Outcome, context: EvaluationContext): Outcome {
  const { from, to } = transition;
  const [out, into] = [chart.path(from), chart.path(to)];
  // What encloses both stays active. A node does not enclose itself, so one that leads to itself is left and entered.
  let shared = 0;
  while (shared < out.length - 1 && shared < into.length - 1 && out[shared] === into[shared]) shared++;
  const top = out[shared] ?? from;

  const left = before.active.filter(id => chart.path(id).includes(top));
  const outcome: Outcome = {
    active: before.active.filter(id => !left.includes(id)),
    values: before.values,
    taken: [...before.taken, transition.id],
    starts: [...before.starts],
  };
  for (const id of left.toReversed()) {
    for (const operation of chart.node(id)?.exit ?? []) perform(operation, outcome, context);
  }
  for (const operation of transition.operations ?? []) perform(operation, outcome, context);

  const entering = into.slice(shared).flatMap(id => chart.node(id) ?? []);
  entering.forEach((node, index) => {
    const next = entering[index + 1];
    if (!next) {
      enter(chart, node, outcome, context);
      return;
    }
    outcome.active.push(node.id);
    for (const operation of node.entry ?? []) perform(operation, outcome, context);
    // The regions beside the one it leads into begin as usual.
    for (const child of chart.children(node.id)) {
      if (child.type === 'region' && child !== next) enter(chart, child, outcome, context);
    }
  });
  outcome.active = chart.sorted(outcome.active);
  return outcome;
}

/**
 * Work out which of several transitions can be taken.
 * @param transitions - The transitions, in the order in which they are tried
 * @param context - What their guards can read
 * @returns Those that may be, and whether one of them surely is
 */
function choose(
  transitions: readonly Transition[],
  context: EvaluationContext,
): { options: Transition[]; sure: boolean } {
  const options: Transition[] = [];
  for (const transition of transitions) {
    if (!canAfford(transition, context)) continue;
    const passes: Truth = transition.guard ? evaluate(transition.guard, context) : true;
    if (passes !== false) options.push(transition);
    if (passes === true) return { options, sure: true };
  }
  return { options, sure: false };
}

/**
 * Tell whether everything in a node is over, so that a transition without an event can lead out of it.
 * @param chart - The chart
 * @param node - The node, which is active
 * @param active - The IDs of all active nodes
 * @returns Whether it is
 */
function isComplete(chart: Chart, node: MachineNode, active: readonly string[]): boolean {
  const children = chart.children(node.id);
  if (node.type === 'parallel') return children.every(region => isComplete(chart, region, active));
  return children.length === 0 || children.some(({ id, type }) => type === 'final' && active.includes(id));
}

const keyOf = ({ active, values, starts }: Outcome): string => JSON.stringify([active, values, starts]);

/**
 * Go on for as long as no event is needed.
 * @param chart - The chart
 * @param begun - Where the machine can stand
 * @param context - What can be read
 * @returns Where it can come to rest
 */
export function settle(chart: Chart, begun: readonly Outcome[], context: EvaluationContext): Outcomes {
  const seen = new Set(begun.map(keyOf));
  const queue = [...begun];
  const resting: Outcome[] = [];
  for (let outcome = queue.shift(); outcome; outcome = queue.shift()) {
    const { active, values } = outcome;
    const reading = withValues(context, values);
    const steps: Transition[] = [];
    let sure = false;
    for (const id of active) {
      const node = chart.node(id);
      if (!node || !isComplete(chart, node, active)) continue;
      const choice = choose(
        chart.leaving(id).filter(({ trigger }) => !trigger),
        reading,
      );
      // Whatever else is possible is still so after a step that is sure.
      if (choice.sure) steps.length = 0;
      steps.push(...choice.options);
      sure = choice.sure;
      if (sure) break;
    }
    if (!sure) resting.push(outcome);
    for (const transition of steps) {
      const next = take(chart, transition, outcome, context);
      const key = keyOf(next);
      if (seen.has(key)) continue;
      if (seen.size >= MOST) {
        // Too many, or a chart that goes round in circles. Better to show where it got to than nothing.
        return { outcomes: resting.length > 0 ? resting : [outcome], incomplete: true };
      }
      seen.add(key);
      queue.push(next);
    }
  }
  return resting.length > 0 ? { outcomes: resting, incomplete: false } : { outcomes: [...begun], incomplete: true };
}

/**
 * Find the properties of an event that guards ask a yes or no about.
 * @param expression - A guard
 * @returns Their names
 */
function questionsIn(expression: Expression): string[] {
  switch (expression.op) {
    case 'all':
    case 'any':
      return expression.of.flatMap(questionsIn);
    case 'not':
      return questionsIn(expression.of);
    case 'compare': {
      const { left, right } = expression;
      return 'event' in left && 'value' in right && typeof right.value === 'boolean' ? [left.event] : [];
    }
    default:
      return [];
  }
}

/** Those found before. A turn is followed many times over, always with the same guards. */
const questions = new WeakMap<Expression, readonly string[]>();

/**
 * Find the properties of an event that a guard asks a yes or no about. Done once for each.
 * @param guard - The guard
 * @returns Their names
 */
function questionsOf(guard: Expression): readonly string[] {
  const found = questions.get(guard) ?? questionsIn(guard);
  questions.set(guard, found);
  return found;
}

/**
 * Suppose every answer to what is asked about an event and not known. An attack hits or misses, even if nobody says which,
 * so it does not stay unrolled.
 * @param guards - What asks
 * @param context - What is known
 * @returns The same, once for each answer
 */
function suppose(guards: readonly Expression[], context: EvaluationContext): EvaluationContext[] {
  const unanswered = new Set(guards.flatMap(questionsOf).filter(name => context.event?.[name] === undefined));
  if (unanswered.size === 0) return [context];
  return [...unanswered].reduce<EvaluationContext[]>(
    (contexts, name) =>
      contexts.flatMap(known => [true, false].map(answer => ({ ...known, event: { ...known.event, [name]: answer } }))),
    [context],
  );
}

/**
 * Let a machine react to an event.
 * @param chart - The chart
 * @param before - Where it stands
 * @param triggers - Tells whether an event triggers a transition
 * @param context - What can be read
 * @param onlyExplained - Whether to leave out what does not account for the event
 * @returns Where it can stand then. Where it stood, if the event means nothing to it
 */
export function react(
  chart: Chart,
  before: Configuration,
  triggers: (transition: Transition) => boolean,
  context: EvaluationContext,
  onlyExplained = false,
): Outcomes {
  const start: Outcome = { ...before, taken: [], starts: [] };
  const { active } = before;
  const triggered = new Map(active.map(id => [id, chart.leaving(id).filter(triggers)]));
  const concerned = [...triggered.values()].flat();
  const guards = concerned.flatMap(({ guard }) => guard ?? []);
  const explaining = concerned.filter(({ explains }) => explains);
  let leaves: string[] | undefined;

  const reached: Outcome[] = [];
  let incomplete = false;
  for (const supposed of suppose(guards, context)) {
    const reading = withValues(supposed, before.values);
    // Most of what may be the case is ruled out at once.
    const canExplain = ({ guard }: Transition): boolean => !guard || evaluate(guard, reading) !== false;
    if (onlyExplained && !explaining.some(canExplain)) continue;
    leaves ??= active.filter(id => !chart.children(id).some(child => active.includes(child.id)));
    let combinations: Transition[][] = [[]];
    for (const leaf of leaves) {
      const options: Transition[] = [];
      let sure = false;
      for (const id of chart.path(leaf).toReversed()) {
        const choice = choose(triggered.get(id) ?? [], reading);
        options.push(...choice.options);
        sure = choice.sure;
        if (sure) break;
      }
      if (options.length === 0) continue;
      combinations = combinations.flatMap(others => [
        ...options.map(option => [...others, option]),
        ...(sure ? [] : [others]),
      ]);
      if (combinations.length > MOST) {
        combinations.length = MOST;
        incomplete = true;
      }
    }
    if (onlyExplained) {
      combinations = combinations.filter(chosen => chosen.some(({ explains }) => explains));
      if (combinations.length === 0) continue;
    }
    const next = combinations.map(chosen => {
      const inner = [...new Set(chosen)].filter(
        ({ from }) => !chosen.some(other => other.from !== from && chart.path(other.from).includes(from)),
      );
      return inner.reduce(
        // Another region may have left the state already.
        (outcome, transition) =>
          outcome.active.includes(transition.from) ? take(chart, transition, outcome, supposed) : outcome,
        start,
      );
    });
    const settled = settle(chart, next, supposed);
    reached.push(...settled.outcomes);
    incomplete ||= settled.incomplete;
  }
  return { outcomes: reached, incomplete };
}

/**
 * Begin a machine.
 * @param chart - The chart
 * @param context - What can be read
 * @returns Where it can stand
 */
export function begin(chart: Chart, context: EvaluationContext): Outcomes {
  const outcome: Outcome = { active: [], values: {}, taken: [], starts: [] };
  for (const node of chart.children(undefined)) if (node.type === 'initial') enter(chart, node, outcome, context);
  return settle(chart, [outcome], context);
}

/** The most configurations kept of one machine. */
export const MOST_CONFIGURATIONS = MOST;
