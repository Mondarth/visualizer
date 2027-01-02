import type { RecordedUse } from '@module/live/record';

/*
 * What the GM allows outside combat. Nothing here depends on Foundry or a game system: its vocabulary says
 * what can be limited. For now these rules decide what is shown;
 * later they are to decide what can be done as well.
 */

/**
 * What the rules start from:
 * - `everything`: there are no limits
 * - `nothing`: nothing of the categories that the game system has, such as attacks and spells
 * - `switches`: each category is allowed or not
 * - `limit`: a number of one budget for each actor, such as Actions, until the GM allows more
 */
export const BASES = ['everything', 'nothing', 'switches', 'limit'] as const;
export type Basis = (typeof BASES)[number];

/** Whether something is always allowed or never, whatever the rules start from. */
export type Ruling = 'allowed' | 'forbidden';

/** A ruling on every item of one kind, whoever has it. */
export interface GeneralException {
  /** The type of the item, as a spell and a piece of equipment can share an identifier. */
  type: string;
  identifier: string;
  /** For the GM to recognize it by. */
  name: string;
  ruling: Ruling;
}

export interface OutsideRules {
  basis: Basis;
  /** With `switches`, the IDs of the categories that are allowed. */
  categories: string[];
  /** With `limit`, how many of the budget each actor has. */
  amount: number;
  /** Counts how often the GM gave everybody all of the limit back. */
  grant: number;
  /** The same for single actors, by UUID. */
  grants: { actor: string; grant: number }[];
  exceptions: GeneralException[];
}

/** What the rules need to know about a use. */
export interface OutsideTraits {
  /** The type of the item. */
  type: string;
  /** The ID of its category. Left out, if it has none, and so is never forbidden as a whole. */
  category?: string;
  /** Whether it takes one of the budget that the GM can limit. */
  limited?: true;
  /** What the GM decided for this very item. */
  ruling?: Ruling;
  /** How many attacks the actor can make for one of the budget. */
  attacks: number;
}

/** What an actor spent of its limit. */
export interface OutsideSpending {
  /** The UUID of the actor. */
  actor: string;
  /** The grant it was spent from. It no longer counts after another. */
  grant: string;
  /** How many attacks the actor can make for one of the budget. 1, if left out. */
  perOne?: number;
  /** The IDs of the attacks made. */
  attacks: string[];
  /** The IDs of whatever else cost one. */
  others: string[];
}

/** The rules until the GM decides otherwise. */
export const DEFAULT_RULES: OutsideRules = {
  basis: 'everything',
  categories: [],
  amount: 1,
  grant: 0,
  grants: [],
  exceptions: [],
};

/** How many of the budget the GM can allow. */
export const AMOUNTS = { min: 1, max: 20 } as const;

/**
 * Identify the grant that an actor spends from.
 * @param rules - The rules
 * @param actor - The UUID of the actor
 * @returns The grant, another one each time the GM gives the limit back
 */
const grantOf = (rules: OutsideRules, actor: string): string =>
  `${rules.grant}/${rules.grants.find(known => known.actor === actor)?.grant ?? 0}`;

/**
 * Find what still counts of what an actor spent.
 * @param rules - The rules
 * @param spending - What each actor spent
 * @param actor - The UUID of the actor
 * @returns What it spent since the GM last gave it back, if anything
 */
export const spendingOf = (
  rules: OutsideRules,
  spending: readonly OutsideSpending[],
  actor: string,
): OutsideSpending | undefined =>
  spending.find(known => known.actor === actor && known.grant === grantOf(rules, actor));

/**
 * Count what was spent of the budget.
 * @param spending - What was spent
 * @returns How many that takes
 */
export const amountSpent = (spending: OutsideSpending): number =>
  spending.others.length + Math.ceil(spending.attacks.length / (spending.perOne ?? 1));

/**
 * Find the ruling that applies to a use, if the basic rule does not.
 * @param rules - The rules
 * @param use - The use
 * @returns The ruling on the item itself, or else on all of its kind
 */
const rulingOn = (rules: OutsideRules, use: RecordedUse): Ruling | undefined =>
  use.outside?.ruling ??
  rules.exceptions.find(({ type, identifier }) => type === use.outside?.type && identifier === use.identifier)?.ruling;

/**
 * Add a use to what its actor spent.
 * @param rules - The rules
 * @param spending - What each actor spent
 * @param use - The use
 * @returns What the actor spent with it
 */
function spend(rules: OutsideRules, spending: readonly OutsideSpending[], use: RecordedUse): OutsideSpending {
  const actor = use.combatant;
  const before = spendingOf(rules, spending, actor);
  const { attacks = [], others = [] } = before ?? {};
  const add = (known: string[]): string[] => (known.includes(use.id) ? known : [...known, use.id]);
  // Only an attack with a weapon can be one of several for the same.
  const isAttack = use.kind !== 'use';
  return {
    actor,
    grant: grantOf(rules, actor),
    perOne: use.outside?.attacks ?? 1,
    attacks: isAttack ? add(attacks) : attacks,
    others: isAttack ? others : add(others),
  };
}

/**
 * Judge a use by the rules.
 * @param rules - The rules
 * @param spending - What each actor spent
 * @param use - The use
 * @returns Whether it is allowed
 */
export function isAllowed(rules: OutsideRules, spending: readonly OutsideSpending[], use: RecordedUse): boolean {
  const ruling = rulingOn(rules, use);
  if (ruling) return ruling === 'allowed';
  const { category, limited } = use.outside ?? {};
  switch (rules.basis) {
    case 'everything':
      return true;
    case 'nothing':
      return category === undefined;
    case 'switches':
      return category === undefined || rules.categories.includes(category);
    case 'limit':
      return !limited || amountSpent(spend(rules, spending, use)) <= rules.amount;
  }
}

/**
 * Note what an allowed use costs.
 * @param rules - The rules
 * @param spending - What each actor spent
 * @param use - The use
 * @returns What each spent with it. An attack costs nothing before it is rolled, and an exception never does
 */
export function addSpending(
  rules: OutsideRules,
  spending: readonly OutsideSpending[],
  use: RecordedUse,
): OutsideSpending[] {
  const free = rules.basis !== 'limit' || !use.outside?.limited || use.kind === 'begun';
  if (free || rulingOn(rules, use)) return [...spending];
  return [...spending.filter(({ actor }) => actor !== use.combatant), spend(rules, spending, use)];
}
