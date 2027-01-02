import type { Operand } from './definition';

/*
 * What a game system has names for. Charts, and the rules and formulas to come, refer to these by ID, so that nothing else
 * in the model, the engine or the display has to know a particular game. Labels are localization keys.
 */

/** Something a participant has a limited amount of, that comes back by itself. */
export interface BudgetEntry {
  id: string;
  /** What one of them is called. */
  label: string;
  /** What several of them are called. */
  plural: string;
  /** How many there are, unless something says otherwise. */
  amount: number;
  /** Where a machine keeps count of what is left. */
  counter: string;
  /** Whether it can only be spent in one's own turn. */
  ownTurnOnly?: true;
  /** Whether a GM can limit how many there are for each actor outside combat. Of one budget at most. */
  limitedOutside?: true;
}

/** What using something takes. */
export interface ActivationEntry {
  id: string;
  /** The ID of the budget it takes one of. */
  pays?: string;
  /** The ID of the budget it takes one of in somebody else's turn, if that is another. */
  paysElsewhere?: string;
  /** The ID of the budget it takes one of on every turn that it lasts. */
  paysEachTurn?: string;
}

/** Something that is spent, but is not a budget: it does not come back by itself, or depends on something else. */
export interface ResourceEntry {
  id: string;
  label: string;
}

export interface EventEntry {
  id: string;
  /** Can name `{role}`, whom it happens to, and `{machine}`. */
  label: string;
  /** Sent by machines to each other, and by nothing outside this module. */
  synthetic?: true;
  /** The path of what it changes about whoever it happens to. */
  changes?: string;
  /** The ID of a status. An effect that brings it tells of this, in place of the general `status.gained`. */
  status?: string;
}

/** Something that an event tells, which conditions can read. */
export interface PropertyEntry {
  id: string;
  label: string;
  /** What about a participant it depends on. Of whoever the event happens to, if no role is given. */
  dependsOn?: { role?: string; path: string };
  /** That it says which mastery or properties a weapon has. */
  ofWeapon?: 'mastery' | 'property';
}

export interface RollEntry {
  id: string;
  label: string;
  /** The path of what is added to it, where `{ability}` stands for the ability used. */
  bonus?: string;
}

/** A value that formulas can read, as `@` and its ID. */
export interface ValueEntry {
  id: string;
  label: string;
  /** Where it is found. */
  from: Extract<Operand, { role: string } | { event: string }>;
}

/** Something that rules answer. */
export interface QuestionEntry {
  id: string;
  /**
   * What several answers come to:
   * - `mostSpecific`: one of them, from the rule with the most conditions
   * - `highest`: the highest number, as they do not add up
   * - `sum`: their sum
   * - `all`: every one of them, to choose from
   */
  combine: 'mostSpecific' | 'highest' | 'sum' | 'all';
  /** The answers there can be. Any, if left out. */
  among?: readonly (string | number | boolean)[];
  /** The answer if no rule gives one. */
  otherwise?: string | number | boolean;
}

/** A kind of use that a GM can allow or forbid outside combat. */
export interface CategoryEntry {
  id: string;
  /** What several of them are called, by itself. */
  label: string;
  /** The same within a sentence. */
  inline: string;
}

/** What an actor can have that rules need, where that is not a feature. */
export interface CapabilityEntry {
  id: string;
}

/** A path within the data of an actor, or of its turn. */
export interface PathEntry {
  id: string;
  /** What it is called in a diagram. It is shown as it is, if left out. */
  label?: string;
  /** Whether damage is taken from it. Of one path at most. */
  health?: true;
}

/** Everything that a game system has names for. */
export interface Vocabulary {
  /** What definitions name as their `ruleset`. */
  id: string;
  budgets: readonly BudgetEntry[];
  activations: readonly ActivationEntry[];
  resources: readonly ResourceEntry[];
  events: readonly EventEntry[];
  properties: readonly PropertyEntry[];
  rolls: readonly RollEntry[];
  values?: readonly ValueEntry[];
  /** A path without an entry is shown as it is. */
  paths?: readonly PathEntry[];
  questions?: readonly QuestionEntry[];
  capabilities?: readonly CapabilityEntry[];
  /** The kinds of use that a GM can allow or forbid outside combat. The rest is never forbidden as a whole. */
  categories?: readonly CategoryEntry[];
}

/**
 * Find the budget that something spent belongs to.
 * @param vocabulary - The vocabulary
 * @param resource - The ID of the budget, or the path that counts it
 * @returns The budget, or `undefined` if it is none
 */
export const budgetIn = (vocabulary: Vocabulary | undefined, resource: string): BudgetEntry | undefined =>
  vocabulary?.budgets.find(({ id, counter }) => id === resource || counter === resource);
