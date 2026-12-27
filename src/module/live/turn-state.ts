import type { Attribution, AttackWay, ObservedAttack } from '@module/model/attribute-attacks';
import { attributeAttacks } from '@module/model/attribute-attacks';
import { attackGrants2024, grantModifiers2024 } from '@module/model/definitions/attack-grants-2024';
import { evaluate } from '@module/model/evaluate';
import type { Activity } from '@module/model/compose';
import type { Budget } from '@module/model/grants';
import { grantOptions } from '@module/model/grants';
import type { RecordedUse, Turn } from './record';
import { sameTurn } from './record';

export interface Spent {
  /** The least and most that can have been spent. */
  min: number;
  max: number;
  /** How much there is to spend. */
  of: number;
}

export interface TurnState {
  budgets: Record<Budget, Spent>;
  /** The attacks left in an Attack action already begun. Absent, if none was, or the number is not known. */
  attacksLeft?: { min: number; max: number };
  uses: (RecordedUse & { ownTurn: boolean; ways?: AttackWay[] })[];
  /** Extra attacks that could be made now, or have been, by the ID of the grant. */
  extras: { grant: string; state: 'unlocked' | 'used'; certainty: Activity }[];
  /** The active nodes of the machine that `turn2024` makes. */
  active: Map<string, Activity>;
  /** The active nodes of `reaction2024`. */
  reaction: Map<string, Activity>;
  /** What the combatant used last in the turn being taken now, whoever's that is. */
  latest?: LatestUse;
}

/** A use, and the state it is carried out in. */
export interface LatestUse {
  use: RecordedUse;
  machine: 'turn' | 'reaction';
  /** The node of that machine. */
  host: string;
  certainty: Activity;
}

export interface TurnInput {
  /** What the combatant did since its latest turn began, in order. */
  uses: readonly RecordedUse[];
  /** The identifiers of its features. */
  features: ReadonlySet<string>;
  /** What another module recorded as spent. */
  recorded: Partial<Record<Budget, number>>;
  /** Whether it is the combatant's turn now. */
  current: boolean;
  /** The turn being taken now. */
  now?: Turn | undefined;
}

const COSTS: Partial<Record<string, Budget>> = { action: 'action', bonus: 'bonusAction', reaction: 'reaction' };

const inOwnTurn = ({ combatant, turn }: RecordedUse): boolean => combatant === turn.combatant;

/**
 * What using something costs, going by its activation.
 * @param use - The use
 * @returns The budget, or `undefined` if it costs none of them
 */
function costOf(use: RecordedUse): Budget | undefined {
  const cost = COSTS[use.activation ?? ''];
  // Nobody has an action in somebody else's turn: it was readied, or allowed as a Reaction by a feature.
  return cost === 'action' && !inOwnTurn(use) ? 'reaction' : cost;
}

/**
 * Work out where a combatant's turn stands from what it was seen to do.
 * @param input - What is known
 * @returns The state of its turn
 */
export function computeTurnState(input: TurnInput): TurnState {
  const { uses, features, recorded, current, now } = input;
  const surged = uses.some(use => use.identifier === 'action-surge' && inOwnTurn(use));
  const total: Record<Budget, number> = { action: surged ? 2 : 1, bonusAction: 1, reaction: 1 };
  const direct: Record<Budget, number> = { action: 0, bonusAction: 0, reaction: 0 };
  for (const use of uses) {
    const cost = use.kind === 'use' ? costOf(use) : undefined;
    if (cost) direct[cost] += 1;
  }
  const left = (budget: Budget): number => Math.max(0, total[budget] - direct[budget]);

  // Legendary actions, lair actions and the like have a budget of their own.
  const asAttack = (use: RecordedUse): ObservedAttack[] => {
    const { id, turn, activation, attack } = use;
    if (!attack || (activation !== null && !(activation in COSTS))) return [];
    return [{ id, turn: `${turn.round}.${turn.combatant}`, ownTurn: inOwnTurn(use), ...attack }];
  };
  const attribute = (observed: ObservedAttack[]): Attribution =>
    attributeAttacks(
      observed,
      { features, budgets: { action: left('action'), bonusAction: left('bonusAction'), reaction: left('reaction') } },
      attackGrants2024,
      grantModifiers2024,
    );
  const attacks = uses.filter(({ kind }) => kind === 'attack').flatMap(asAttack);
  const attribution = attribute(attacks);
  const waysOf = new Map(attribution.attacks.map(({ id, ways }) => [id, ways]));

  const spent = (budget: Budget): Spent => {
    const min = Math.max(direct[budget] + attribution.spent[budget].min, recorded[budget] ?? 0);
    return { min, max: Math.max(min, direct[budget] + attribution.spent[budget].max), of: total[budget] };
  };
  const budgets = { action: spent('action'), bonusAction: spent('bonusAction'), reaction: spent('reaction') };

  const options = grantOptions(attackGrants2024, grantModifiers2024, features);
  const allowed = options.find(({ grant }) => grant.id === 'attack-action')?.grant.attacks ?? 1;
  /**
   * Count the attacks made with a grant.
   * @param grant - The grant's ID
   * @returns The attacks that must have been, and those that can have been
   */
  const madeWith = (grant: string): { min: number; max: number } => {
    const ways = attribution.attacks.map(attack => attack.ways).filter(list => list.some(way => way.grant === grant));
    return { min: ways.filter(list => list.every(way => way.grant === grant)).length, max: ways.length };
  };
  const made = madeWith('attack-action');
  const attacksLeft = {
    min: Math.max(0, allowed * attribution.spent.action.min - made.max),
    max: Math.max(0, allowed * attribution.spent.action.max - made.min),
  };
  const counted = made.max > 0 && !features.has('multiattack');

  const own = attacks.filter(({ ownTurn }) => ownTurn);
  const extras = attackGrants2024.flatMap(({ id, unlockedBy }): TurnState['extras'] => {
    const ways = options.filter(({ grant }) => grant.id === id);
    if (!current || !unlockedBy || ways.length === 0) return [];
    const used = madeWith(id);
    if (used.max > 0) return [{ grant: id, state: 'used', certainty: used.min > 0 ? 'certain' : 'possible' }];

    const outcomes = own
      .filter(
        attack => unlockedBy.during === 'any' || waysOf.get(attack.id)?.some(way => way.grant === 'attack-action'),
      )
      .flatMap(({ data }) => {
        const unlocked = evaluate(unlockedBy.when, { event: data });
        return ways.map(({ grant: { cost }, modifier }) => {
          const { choice } = modifier ?? {};
          const chosen = choice ? evaluate(choice.when, { unlock: data }) : true;
          const affordable = cost === 'none' || budgets[cost].min < budgets[cost].of;
          if (unlocked === false || chosen === false || !affordable) return false;
          const paid = cost === 'none' || budgets[cost].max < budgets[cost].of;
          return unlocked === true && chosen === true && paid ? true : 'unknown';
        });
      });
    if (outcomes.includes(true)) return [{ grant: id, state: 'unlocked', certainty: 'certain' }];
    return outcomes.includes('unknown') ? [{ grant: id, state: 'unlocked', certainty: 'possible' }] : [];
  });

  const state: TurnState = {
    budgets,
    ...(counted && attacksLeft.max > 0 && { attacksLeft }),
    uses: uses.map(use => ({
      ...use,
      ownTurn: inOwnTurn(use),
      ...(waysOf.has(use.id) && { ways: waysOf.get(use.id) ?? [] }),
    })),
    extras,
    active: new Map(),
    reaction: budgetNodes('', budgets.reaction),
  };
  const last = uses.at(-1);
  if (last && now && sameTurn(last.turn, now)) {
    // Nothing is known yet of an attack that has only begun, but it can be told what it could be made with.
    const ways =
      last.kind === 'begun' ? attribute([...attacks, ...asAttack(last)]).attacks.at(-1)?.ways : waysOf.get(last.id);
    state.latest = { use: last, ...hostOf(last, ways ?? []) };
  }
  state.active = current ? activeNodes(state, features) : new Map([['waiting', 'certain']]);
  return state;
}

/**
 * Find the active nodes of a budget.
 * @param prefix - What the IDs of its nodes begin with
 * @param spent - The budget
 * @returns The nodes
 */
function budgetNodes(prefix: string, spent: Spent): Map<string, Activity> {
  const { min, max, of } = spent;
  if (min >= of) return new Map([[`${prefix}spent`, 'certain']]);
  if (max < of) return new Map([[`${prefix}available`, 'certain']]);
  return new Map([
    [`${prefix}available`, 'possible'],
    [`${prefix}spent`, 'possible'],
  ]);
}

/**
 * Find the state that something is carried out in.
 * @param use - The use
 * @param ways - What it can have been made with, for an attack
 * @returns The state
 */
function hostOf(use: RecordedUse, ways: AttackWay[]): Omit<LatestUse, 'use'> {
  const grants = new Set(ways.map(way => way.grant));
  const [first] = grants;
  const grant = grants.has('attack-action') ? 'attack-action' : first;
  const certainty = grants.size > 1 ? 'possible' : 'certain';
  if (grant === 'attack-action') return { machine: 'turn', host: 'action.attacking', certainty };
  if (grant !== undefined && grant !== 'reaction') return { machine: 'turn', host: `grant.${grant}.used`, certainty };

  const cost = costOf(use);
  if (grant === 'reaction' || cost === 'reaction') return { machine: 'reaction', host: 'underway', certainty };
  if (cost === 'bonusAction') return { machine: 'turn', host: 'bonus.underway', certainty };
  if (cost === 'action')
    return { machine: 'turn', host: use.attack ? 'action.attacking' : 'action.underway', certainty };
  // It costs nothing that a region stands for.
  return { machine: 'turn', host: inOwnTurn(use) ? 'acting' : 'waiting', certainty };
}

/**
 * Find the active nodes of the turn's machine.
 * @param state - The state of the turn
 * @param features - The identifiers of the combatant's features
 * @returns The nodes. Object interactions and movement are missing: nothing in chat shows them
 */
function activeNodes(state: TurnState, features: ReadonlySet<string>): Map<string, Activity> {
  const { budgets, attacksLeft, uses, extras } = state;
  const active = new Map<string, Activity>([['acting', 'certain']]);
  const choose = (region: string, spent: Spent): void => {
    for (const [id, activity] of budgetNodes(`${region}.`, spent)) active.set(id, activity);
  };
  const once = (region: string, done: boolean): void => {
    active.set(`${region}.${done ? 'spent' : 'available'}`, 'certain');
  };

  if (attacksLeft && attacksLeft.min > 0) active.set('action.attacking', 'certain');
  else {
    choose('action', budgets.action);
    if (attacksLeft) {
      active.set('action.attacking', 'possible');
      if (active.has('action.spent')) active.set('action.spent', 'possible');
    }
  }
  choose('bonus', budgets.bonusAction);
  once(
    'slot',
    uses.some(({ spellSlot, ownTurn }) => spellSlot && ownTurn),
  );
  if (features.has('action-surge')) once('surge', budgets.action.of > 1);

  const known = new Map(extras.map(extra => [extra.grant, extra]));
  for (const { id, unlockedBy, feature } of attackGrants2024) {
    if (!unlockedBy || (feature !== undefined && !features.has(feature))) continue;
    const extra = known.get(id);
    active.set(`grant.${id}.${extra?.state ?? 'locked'}`, extra?.certainty ?? 'certain');
  }
  return active;
}
