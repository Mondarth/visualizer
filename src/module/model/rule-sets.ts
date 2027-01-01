import type { MachineDefinition, Transition } from './definition';
import type { Budget } from './definitions/vocabulary-5e';

/*
 * Changes come in sets that a GM turns on and off as a whole. A set holds only what differs from the charts, rules, formulas
 * and vocabulary of the game system. It is plain data, whoever made it.
 */

/** Changes how many of a budget there are. Only the Reaction's chart can count further than one so far. */
export interface AmountChange {
  block: 'vocabulary';
  table: 'budgets';
  /** The ID of the budget. */
  id: Extract<Budget, 'reaction'>;
  amount: number;
}

/** Items that a change is about. */
export interface ItemGroup {
  /** What they are called. Text, or a localization key. */
  label: string;
  /** What the game system identifies them by, whatever their names. */
  identifiers: readonly string[];
}

/** Adds a way to use items: one that takes something else than usual. */
export interface UseChange {
  block: 'rules';
  table: 'uses';
  items: ItemGroup;
  /** The ID of the budget that it takes one of. */
  cost: Budget;
}

/** Changes how much items heal when they are used in a certain way. */
export interface HealingChange {
  block: 'formulas';
  table: 'healing';
  items: ItemGroup;
  /** The ID of the budget that the use takes one of. */
  cost: Budget;
  /** How much each part of the healing is. It can read `@healing.most`, the most that the dice can give. */
  formula: string;
}

/** Adds a transition to a chart, between states that it has. */
export interface TransitionChange {
  block: 'charts';
  table: 'transitions';
  /** The ID of the chart. */
  chart: string;
  transition: Transition;
}

/** Something that a set changes. */
export type RuleChange = AmountChange | UseChange | HealingChange | TransitionChange;

/** Changes to the game system that belong together. */
export interface RuleSet {
  id: string;
  /** What it is called. Text, or a localization key. */
  label: string;
  /** What it does, for a person. Text, or a localization key. */
  hint: string;
  /** The ID of the game system that it changes. It cannot be used with another. */
  system: string;
  /** What it came with, such as the ID of a module. */
  source: string;
  changes: readonly RuleChange[];
}

/** How many of a budget there are under change sets, and the set that says so. */
export interface ChangedAmount {
  amount: number;
  set: RuleSet;
}

/**
 * Find how many of each budget there are under change sets.
 * @param sets - The sets that are on. The first that changes something decides it
 * @returns What they change, by the ID of the budget
 */
export function amountsUnder(sets: readonly RuleSet[]): Partial<Record<Budget, ChangedAmount>> {
  const found: Partial<Record<Budget, ChangedAmount>> = {};
  for (const set of sets) {
    for (const change of set.changes)
      if (change.table === 'budgets') found[change.id] ??= { amount: change.amount, set };
  }
  return found;
}

/** A way to use an item under change sets, and the set that it comes from. */
export interface ChangedUse {
  cost: Budget;
  set: RuleSet;
}

/** How much an item heals under change sets if it is used in a certain way. */
export interface ChangedHealing extends ChangedUse {
  formula: string;
}

/**
 * Leave out what an earlier set decided already.
 * @param changes - The changes, the one that decides first
 * @returns One for each way to use the item
 */
const firstOfEach = <Change extends ChangedUse>(changes: Change[]): Change[] =>
  changes.filter(({ cost }, index) => changes.findIndex(other => other.cost === cost) === index);

/**
 * Find the ways to use an item that change sets add.
 * @param sets - The sets that are on. The first that changes something decides it
 * @param item - The identifier of the item
 * @returns The ways
 */
export const usesUnder = (sets: readonly RuleSet[], item: string): ChangedUse[] =>
  firstOfEach(
    sets.flatMap(set =>
      set.changes.flatMap(change =>
        change.table === 'uses' && change.items.identifiers.includes(item) ? { cost: change.cost, set } : [],
      ),
    ),
  );

/**
 * Find how much an item heals under change sets.
 * @param sets - The sets that are on. The first that changes something decides it
 * @param item - The identifier of the item
 * @returns What they change, for each way to use it
 */
export const healingUnder = (sets: readonly RuleSet[], item: string): ChangedHealing[] =>
  firstOfEach(
    sets.flatMap(set =>
      set.changes.flatMap(change =>
        change.table === 'healing' && change.items.identifiers.includes(item)
          ? { cost: change.cost, formula: change.formula, set }
          : [],
      ),
    ),
  );

/**
 * Find the transitions that change sets add to a chart.
 * @param sets - The sets that are on. Of two with the same ID, the first counts
 * @param chart - The ID of the chart
 * @returns The transitions, each with the set that it comes from
 */
export function transitionsUnder(sets: readonly RuleSet[], chart: string): Transition[] {
  const found = sets.flatMap(({ label, changes }) =>
    changes.flatMap((change): Transition[] =>
      change.table === 'transitions' && change.chart === chart
        ? [{ ...change.transition, provenance: { origin: 'set', ref: label } }]
        : [],
    ),
  );
  return found.filter(({ id }, index) => found.findIndex(other => other.id === id) === index);
}

/**
 * Add transitions to a chart.
 * @param machine - The chart
 * @param added - The transitions. Those between states that it does not have, or whose ID it has already, are left out
 * @returns The chart with them
 */
export function withTransitions(machine: MachineDefinition, added: readonly Transition[] = []): MachineDefinition {
  const states = new Set(machine.nodes.map(({ id }) => id));
  const taken = new Set(machine.transitions.map(({ id }) => id));
  const fitting = added.filter(({ id, from, to }) => states.has(from) && states.has(to) && !taken.has(id));
  return fitting.length === 0 ? machine : { ...machine, transitions: [...machine.transitions, ...fitting] };
}
