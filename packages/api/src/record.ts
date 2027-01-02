import type { Wait } from './definition';
import type { OutsideTraits } from './outside';
import type { Run } from './runtime';

/*
 * What clients tell each other about a combat, in this module's own terms. Nothing here depends on how dnd5e, or any
 * module that automates it, stores or announces things: their sources translate.
 */

/** A turn: whose, and in which round. */
export interface Turn {
  round: number;
  combatant: string;
}

/** The place of the record of what is done outside combat, where others have the ID of a combat. */
export const OUTSIDE = 'outside';

/** Outside combat nobody takes turns, so everything done there is in this one. */
export const NO_TURN: Turn = { round: 0, combatant: '' };

/** Something a combatant did. */
export interface RecordedUse {
  /** Identifies the use, so that a later report about it replaces an earlier one. */
  id: string;
  /** The ID of the chat card it belongs to, which several attacks can share. */
  card: string;
  /** The source that reported it. */
  source: string;
  /** The combatant's ID, or the UUID of the actor for what is done outside combat. */
  combatant: string;
  /** The turn it was done in, whoever's that was. */
  turn: Turn;
  /** What was used. Absent, if it is not for everybody to know. */
  name?: string;
  /** The activity used, for finding its diagrams. Absent like the name. */
  activity?: { item: string; id: string };
  /** The UUIDs of the tokens targeted. */
  targets: string[];
  /** `attack`: an attack made with a weapon. `use`: anything else. `begun`: an attack nothing has been rolled for yet. */
  kind: 'attack' | 'use' | 'begun';
  activation: string | null;
  /** The identifier of the feature or item used. */
  identifier: string;
  spellSlot: boolean;
  attack?: {
    /** What the conditions of grants read. A property left out is unknown, which is not the same as `false` or `null`. */
    data: Record<string, unknown>;
    /** The grant or modifier used, where another module recorded it. */
    recorded?: string;
  };
  /** What has to happen for the use to go on. Absent, once it is over. */
  waitsFor?: Wait;
  /** What the GM's rules need to know. Only outside combat. */
  outside?: OutsideTraits;
  /** The GM's rules did not allow it. Only outside combat. */
  refused?: true;
}

/**
 * Tell whether something was used in the turn of whoever used it.
 * @param use - The use
 * @param use.combatant - Who used it
 * @param use.turn - The turn
 * @returns Whether it was
 */
export const inOwnTurn = ({ combatant, turn }: Pick<RecordedUse, 'combatant' | 'turn'>): boolean =>
  combatant === turn.combatant;

/** Something that happened to a combatant in its own turn, besides what it used. */
export interface RecordedEvent {
  /** Identifies it, such as by the ID of the move or the chat card that it came of. */
  id: string;
  /** The ID of the event, one of those that the game system has recorded for its turns. */
  event: string;
  combatant: string;
  turn: Turn;
}

/** How much a source knows a combatant to have spent. */
export interface RecordedSpending {
  source: string;
  combatant: string;
  /** By the ID of the budget. */
  budgets: Partial<Record<string, number>>;
}

/** The charts of something an actor used, and where they stand. */
export interface RecordedRun {
  /** The UUID of the actor. */
  actor: string;
  /** The ID of the chat card. */
  card: string;
  /** The round it was used in. 0 outside combat. */
  round: number;
  /** What was used, from which the charts are made. */
  activity: { item: string; id: string };
  run: Run;
  /** The ID of the effect that kept it waiting until all its turns were taken. The card is that effect too, until there is one. */
  casting?: string;
  /** Whether anything that came of it, such as Concentration, still lasts. Absent, if nothing ever did. */
  lasting?: 'ongoing' | 'over';
}

/** Something a client reports. */
export type TurnReport =
  /** A turn has begun. `first`: it is the combat's first, so nothing came before it. */
  | { type: 'turn'; turn: Turn; first: boolean }
  | { type: 'use'; use: RecordedUse }
  | { type: 'event'; event: RecordedEvent }
  /** Something reported before did not happen, or no longer counts. */
  | { type: 'retract'; id: string }
  | { type: 'spending'; spending: RecordedSpending }
  /** Only the client that keeps the record runs charts, so no other reports this. */
  | { type: 'run'; run: RecordedRun };

/**
 * Compare two turns.
 * @param one - A turn
 * @param other - Another
 * @returns Whether they are the same
 */
export const sameTurn = (one: Turn, other: Turn): boolean =>
  one.round === other.round && one.combatant === other.combatant;
