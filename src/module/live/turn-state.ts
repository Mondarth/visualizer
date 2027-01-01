import type { Activity } from '@module/model/compose';
import type { AttackGrant, Casting } from '@module/model/grants';
import type { Budget, Capability } from '@module/model/definitions/vocabulary-5e';
import { budgetEachTurn, budgetFor } from '@module/model/definitions/vocabulary-5e';
import type { Transition } from '@module/model/definition';
import type { MultiattackPlan } from '@module/model/multiattack';
import type { RecordedEvent, RecordedUse, Turn } from './record';

/** A way an attack could have been made. */
export interface AttackWay {
  grant: string;
  modifier?: string;
  cost: Budget | 'none';
  abilityModifier: AttackGrant['abilityModifier'];
  /** Whether all of its conditions could be checked. */
  verified: boolean;
}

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
  /** Whether attacks were made with an Attack action that allows an unknown number. */
  attacksUncounted: boolean;
  /** Whether something keeps the combatant from acting. What it has not spent is unavailable then. */
  incapacitated: boolean;
  /** How its one spell with a slot stands. It is `unavailable` without a slot, or anything left to cast it with. */
  slot: 'available' | 'possible' | 'unavailable' | 'spent';
  /** Whether the combatant is carrying out its Multiattack in this turn, or has. */
  multiattackEngaged: boolean;
  /** The conditional regions of the turn that the combatant can use, or was seen to. */
  accessible: Set<string>;
  uses: (RecordedUse & { ownTurn: boolean; ways?: AttackWay[] })[];
  /** Extra attacks that could be made now, or have been, by the ID of the grant. */
  extras: { grant: string; state: 'available' | 'spent'; certainty: Activity }[];
  /** The active nodes of the machine that `turn2024` makes. */
  active: Map<string, Activity>;
  /** The active nodes of `reactionChart`. */
  reaction: Map<string, Activity>;
  /** The IDs of the uses that the charts have no explanation for, beginning with the first that does not fit those before it. */
  unexplained: string[];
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
  /** What happened to it in that turn besides, in order, by the ID of the event. */
  events?: readonly RecordedEvent['event'][];
  /** What change sets add to the chart of the turn. */
  added?: readonly Transition[];
  /** The identifiers of its features. */
  features: ReadonlySet<string>;
  /** What it can do besides. Nothing is ruled out, if left out. */
  capabilities?: ReadonlySet<Capability>;
  /** What its Multiattack allows, if it has one. */
  multiattack?: MultiattackPlan | undefined;
  /** Whether something keeps the combatant from acting, such as being Unconscious or dead. */
  incapacitated?: boolean;
  /** What the spells it can spend a slot on cost, and whether it has a slot left. */
  casting?: Casting;
  /** What an action begun in an earlier turn took in the latest one, such as casting for a minute. */
  continued?: Budget | undefined;
  /** How many of a budget there are, where change sets change that. */
  amounts?: Partial<Record<Budget, number>>;
  /** What another module recorded as spent. */
  recorded: Partial<Record<Budget, number>>;
  /** Whether it is the combatant's turn now. */
  current: boolean;
  /** The turn being taken now. */
  now?: Turn | undefined;
}

/** The identifier dnd5e gives the feature. */
const MULTIATTACK = 'multiattack';

/** How an attack that belongs to a Multiattack was made. */
export const MULTIATTACK_WAY: AttackWay = {
  grant: MULTIATTACK,
  cost: 'none',
  abilityModifier: 'normal',
  verified: true,
};

export const isMultiattack = ({ identifier, kind }: RecordedUse): boolean =>
  identifier === MULTIATTACK && kind === 'use';

export const inOwnTurn = ({ combatant, turn }: RecordedUse): boolean => combatant === turn.combatant;

/**
 * Find what using something costs, going by its activation.
 * @param use - The use
 * @returns The budget, or `undefined` if it costs none
 */
export const costOf = (use: RecordedUse): Budget | undefined =>
  budgetFor(use.activation, inOwnTurn(use)) ?? (inOwnTurn(use) ? budgetEachTurn(use.activation) : undefined);

/**
 * Find the state that something is carried out in.
 * @param use - The use
 * @param ways - What it can have been made with, for an attack
 * @returns The state
 */
export function hostOf(use: RecordedUse, ways: AttackWay[]): Omit<LatestUse, 'use'> {
  const grants = new Set(ways.map(way => way.grant));
  const [first] = grants;
  const grant = grants.has('attack-action') ? 'attack-action' : first;
  const certainty = grants.size > 1 ? 'possible' : 'certain';
  if (grant === 'attack-action') return { machine: 'turn', host: 'action.attacking', certainty };
  if (grant !== undefined && grant !== 'reaction') return { machine: 'turn', host: `grant.${grant}.spent`, certainty };

  const cost = costOf(use);
  if (grant === 'reaction' || cost === 'reaction') return { machine: 'reaction', host: 'underway', certainty };
  if (cost === 'bonusAction') return { machine: 'turn', host: 'bonus.underway', certainty };
  if (cost === 'action')
    return { machine: 'turn', host: use.attack ? 'action.attacking' : 'action.underway', certainty };
  // It costs nothing that a region stands for.
  return { machine: 'turn', host: inOwnTurn(use) ? 'acting' : 'waiting', certainty };
}
