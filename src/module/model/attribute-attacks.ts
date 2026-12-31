import type { Expression } from './definition';
import type { Truth } from './evaluate';
import { evaluate } from './evaluate';
import type { AttackGrant, GrantModifier, GrantOption } from './grants';
import type { Budget } from './definitions/vocabulary-5e';
import { dnd5e2024, eachBudget } from './definitions/vocabulary-5e';
import { grantOptions } from './grants';

/** The budgets that nothing can be paid with in somebody else's turn. */
const OWN_TURN_ONLY = new Set<string>(dnd5e2024.budgets.flatMap(budget => ('ownTurnOnly' in budget ? budget.id : [])));

/** An attack seen in play. */
export interface ObservedAttack {
  id: string;
  /** Identifies the turn it was made in, whoever's turn that was. */
  turn: string;
  /** Whether that was the attacker's own turn. */
  ownTurn: boolean;
  /** The grant or modifier used, where another module recorded it. */
  recorded?: string;
  /** What the conditions of grants read. A property left out is unknown, which is not the same as `false` or `null`. */
  data: Record<string, unknown>;
}

/** What is known of the attacker. */
export interface Attacker {
  /** The identifiers of the attacker's features. */
  features: ReadonlySet<string>;
  /** What the attacker had to spend, where it differs from one of each: less what else it was spent on. */
  budgets?: Partial<Record<Budget, number>>;
}

/** A way an attack could have been made. */
export interface AttackWay {
  grant: string;
  modifier?: string;
  cost: Budget | 'none';
  abilityModifier: AttackGrant['abilityModifier'];
  /** Whether all of its conditions could be checked. */
  verified: boolean;
}

/** What a series of attacks could have been, taken together. */
export interface Attribution {
  /** For each attack, every way that fits with all the others. Empty, if nothing known explains it. */
  attacks: { id: string; ways: AttackWay[] }[];
  /** The least and most of each budget that the attacks can have used. */
  spent: Record<Budget, { min: number; max: number }>;
}

interface Choice {
  option: GrantOption;
  verified: boolean;
}

type Assignment = (Choice | null)[];

/** A grant option that an attack meets the conditions of, before considering how the other attacks were made. */
interface Candidate {
  option: GrantOption;
  /** The earlier attacks that would unlock it, by position. Absent, if it needs none. */
  unlocks?: { position: number; outcome: Truth }[];
  outcome: Truth;
}

/**
 * Combine the outcomes of conditions that must all hold.
 * @param outcomes - The outcomes
 * @returns Whether they all hold
 */
function every(outcomes: Truth[]): Truth {
  if (outcomes.includes(false)) return false;
  return outcomes.includes('unknown') ? 'unknown' : true;
}

/**
 * Work out whether an attack meets the conditions of one way of making it.
 * @param option - The way
 * @param attack - The attack
 * @param before - The attacks before it
 * @returns The candidate, or `undefined` if the attack cannot have been made that way
 */
function candidate(
  option: GrantOption,
  attack: ObservedAttack,
  before: readonly ObservedAttack[],
): Candidate | undefined {
  const { grant, modifier } = option;
  if (attack.recorded !== undefined && attack.recorded !== grant.id && attack.recorded !== modifier?.id) return;
  if (!attack.ownTurn && OWN_TURN_ONLY.has(grant.cost)) return;

  const event = { ...attack.data, ownTurn: attack.ownTurn };
  const conditions = [grant.allows, modifier?.choice?.when].filter(
    (condition): condition is Expression => condition !== undefined,
  );
  const { unlockedBy } = grant;
  if (!unlockedBy) {
    const outcome = every(conditions.map(condition => evaluate(condition, { event })));
    return outcome === false ? undefined : { option, outcome };
  }

  const unlocks = before.flatMap((unlock, position) => {
    if (unlock.turn !== attack.turn) return [];
    const outcome = every([
      evaluate(unlockedBy.when, { event: { ...unlock.data, ownTurn: unlock.ownTurn } }),
      ...conditions.map(condition => evaluate(condition, { event, unlock: unlock.data })),
    ]);
    return outcome === false ? [] : [{ position, outcome }];
  });
  return unlocks.length === 0 ? undefined : { option, unlocks, outcome: 'unknown' };
}

/**
 * Work out whether a candidate still fits, given how the attacks before it were made.
 * @param root0 - The candidate
 * @param root0.option - The way of making the attack
 * @param root0.unlocks - The earlier attacks that would unlock it
 * @param root0.outcome - Whether it fits, where it needs none
 * @param earlier - How the attacks before it were made
 * @returns Whether it fits
 */
function fits({ option, unlocks, outcome }: Candidate, earlier: Assignment): Truth {
  if (!unlocks) return outcome;
  const anyAttack = option.grant.unlockedBy?.during === 'any';
  const available = unlocks.filter(
    ({ position }) => anyAttack || earlier[position]?.option.grant.partOfAttackAction === true,
  );
  if (available.length === 0) return false;
  return available.some(unlock => unlock.outcome === true) || 'unknown';
}

/**
 * Work out what a complete or partial assignment uses, and whether that is within the rules' limits.
 * @param assignment - How the attacks were made
 * @param attacks - The attacks
 * @param budgets - What there was to spend
 * @returns What was used, or `undefined` if a limit is exceeded
 */
function usage(
  assignment: Assignment,
  attacks: readonly ObservedAttack[],
  budgets: Record<Budget, number>,
): Attribution['spent'] | undefined {
  const perGrant = new Map<string, { grant: AttackGrant; count: number }>();
  const perTurn = new Map<string, number>();
  const paid = eachBudget(() => 0);

  for (const [index, choice] of assignment.entries()) {
    if (!choice) continue;
    const { grant, modifier } = choice.option;
    const turn = attacks[index]?.turn ?? '';
    const limited = [grant.limit === 'turn' ? grant.id : undefined, modifier?.choice?.limit && modifier.id];
    for (const id of limited) {
      if (id === undefined) continue;
      const key = JSON.stringify([id, turn]);
      if (perTurn.has(key)) return undefined;
      perTurn.set(key, 1);
    }
    const used = perGrant.get(grant.id) ?? { grant, count: 0 };
    used.count += 1;
    perGrant.set(grant.id, used);
    if (grant.cost !== 'none' && grant.cost !== 'action') paid[grant.cost] += 1;
  }

  // An Attack action allows several attacks, and need not have been used in full: only a range is known.
  let fewest = 0;
  let most = 0;
  for (const { grant, count } of perGrant.values()) {
    if (grant.cost !== 'action') continue;
    fewest += Math.ceil(count / grant.attacks);
    most += count;
  }
  most = Math.min(most, budgets.action);
  for (const { grant, count } of perGrant.values()) {
    if (grant.limit === 'attackAction') fewest = Math.max(fewest, count);
  }

  if (fewest > most || paid.bonusAction > budgets.bonusAction || paid.reaction > budgets.reaction) return undefined;
  return {
    action: { min: fewest, max: most },
    bonusAction: { min: paid.bonusAction, max: paid.bonusAction },
    reaction: { min: paid.reaction, max: paid.reaction },
  };
}

/**
 * Work out how a series of attacks could have been made. Neither dnd5e nor the modules around it record which feature
 * an extra attack came from, so this finds every explanation that is consistent for all of the attacks at once, and
 * leaves the choice open where there are several. Attacks beyond what the rules allow are left unexplained, starting
 * from the last.
 * @param attacks - Every attack since the attacker's turn began, in order
 * @param attacker - What is known of the attacker
 * @param grants - The ways to make attacks
 * @param modifiers - What alters them
 * @returns What each attack could have been, and what they can have cost together
 */
export function attributeAttacks(
  attacks: readonly ObservedAttack[],
  attacker: Attacker,
  grants: readonly AttackGrant[],
  modifiers: readonly GrantModifier[],
): Attribution {
  const budgets = { ...eachBudget((_budget, amount) => amount), ...attacker.budgets };
  const options = grantOptions(grants, modifiers, attacker.features);

  const candidates = attacks.map((attack, index) =>
    options.flatMap(option => candidate(option, attack, attacks.slice(0, index)) ?? []),
  );

  const search = (assignment: Assignment, unexplained: number, complete: Assignment[]): Assignment[] => {
    const index = assignment.length;
    if (index === attacks.length) {
      complete.push(assignment);
      return complete;
    }
    for (const possible of candidates[index] ?? []) {
      const fit = fits(possible, assignment);
      if (fit === false) continue;
      const next = [...assignment, { option: possible.option, verified: fit === true }];
      // Safe to check early: whatever a grant depends on comes before it, so no later attack could make room for it.
      if (usage(next, attacks, budgets)) search(next, unexplained, complete);
    }
    if (unexplained > 0) search([...assignment, null], unexplained - 1, complete);
    return complete;
  };

  // Leave as few attacks unexplained as possible, and of those choices, the latest attacks.
  let found: Assignment[] = [];
  for (let unexplained = 0; found.length === 0; unexplained++) found = search([], unexplained, []);
  const gaps = (assignment: Assignment): string => assignment.map(choice => (choice ? 0 : 1)).join('');
  const latest = found.map(gaps).sort()[0];
  found = found.filter(assignment => gaps(assignment) === latest);

  const spent = found.map(assignment => usage(assignment, attacks, budgets)).filter(used => used !== undefined);
  const range = (budget: Budget): { min: number; max: number } => ({
    min: Math.min(...spent.map(used => used[budget].min)),
    max: Math.max(...spent.map(used => used[budget].max)),
  });

  return {
    attacks: attacks.map(({ id }, index) => {
      const ways = new Map<string, AttackWay>();
      for (const choice of found.map(assignment => assignment[index])) {
        if (!choice) continue;
        const { grant, modifier } = choice.option;
        const key = JSON.stringify([grant.id, modifier?.id]);
        ways.set(key, {
          grant: grant.id,
          ...(modifier && { modifier: modifier.id }),
          cost: grant.cost,
          abilityModifier: grant.abilityModifier,
          verified: choice.verified || (ways.get(key)?.verified ?? false),
        });
      }
      return { id, ways: [...ways.values()] };
    }),
    spent: eachBudget(range),
  };
}
