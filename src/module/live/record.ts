import type { ObservedAttack } from '@module/model/attribute-attacks';
import type { Wait } from '@module/model/definition';
import type { Budget } from '@module/model/grants';
import type { Run } from '@module/model/runtime';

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
  attack?: Pick<ObservedAttack, 'data' | 'recorded'>;
  /** What has to happen for the use to go on. Absent, once it is over. */
  waitsFor?: Wait;
}

/** How much a source knows a combatant to have spent. */
export interface RecordedSpending {
  source: string;
  combatant: string;
  budgets: Partial<Record<Budget, number>>;
}

/** The charts of what an actor used last, and where they stand. */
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
}

/** Something a client reports. */
export type TurnReport =
  /** A turn has begun. `first`: it is the combat's first, so nothing came before it. */
  | { type: 'turn'; turn: Turn; first: boolean }
  | { type: 'use'; use: RecordedUse }
  /** Something reported before did not happen, or no longer counts. */
  | { type: 'retract'; id: string }
  | { type: 'spending'; spending: RecordedSpending }
  /** Only the client that keeps the record runs charts, so no other reports this. */
  | { type: 'run'; run: RecordedRun };

/** What is known of a combat's recent turns. */
export interface CombatRecord {
  version: 2;
  /** Whether it goes back to the start of the combat, or as far as records are kept. */
  complete: boolean;
  turns: Turn[];
  uses: RecordedUse[];
  spending: RecordedSpending[];
  /** At most one for each actor. */
  runs: RecordedRun[];
}

/** How many rounds to keep: the current one, and the one before, in which most combatants had their latest turn. */
const ROUNDS_KEPT = 2;

/** Of how many actors to keep what they did outside combat, where no turn comes round to clear it. */
const ACTORS_KEPT = 20;

/**
 * Compare two turns.
 * @param one - A turn
 * @param other - Another
 * @returns Whether they are the same
 */
export const sameTurn = (one: Turn, other: Turn): boolean =>
  one.round === other.round && one.combatant === other.combatant;

/**
 * Create a record of nothing.
 * @returns The record
 */
export function emptyRecord(): CombatRecord {
  return { version: 2, complete: false, turns: [], uses: [], spending: [], runs: [] };
}

/**
 * Note that a turn has begun. Going back to an earlier turn undoes those after it.
 * @param record - The record so far
 * @param turn - The turn
 * @param first - Whether it is the combat's first
 * @returns The new record
 */
function beginTurn(record: CombatRecord, turn: Turn, first: boolean): CombatRecord {
  // Reported more than once, it is still the same turn.
  const latest = record.turns.at(-1);
  if (latest && sameTurn(latest, turn)) return record;
  const base = first ? { ...emptyRecord(), complete: true } : record;
  const earlier = base.turns.findIndex(known => sameTurn(known, turn));
  const turns = (earlier === -1 ? [...base.turns, turn] : base.turns.slice(0, earlier + 1)).filter(
    ({ round }) => round > turn.round - ROUNDS_KEPT,
  );
  return {
    ...base,
    turns,
    uses: base.uses.filter(use => turns.some(kept => sameTurn(kept, use.turn))),
    // Everything is regained at the start of one's own turn.
    spending: base.spending.filter(({ combatant }) => combatant !== turn.combatant),
    runs: base.runs.filter(({ round }) => round > turn.round - ROUNDS_KEPT),
  };
}

/**
 * Add a report to a record.
 * @param record - The record so far
 * @param report - The report
 * @returns The new record
 */
export function applyReport(record: CombatRecord, report: TurnReport): CombatRecord {
  switch (report.type) {
    case 'turn':
      return beginTurn(record, report.turn, report.first);
    case 'use': {
      const { use } = report;
      if (sameTurn(use.turn, NO_TURN)) {
        const others = record.uses.filter(({ combatant }) => combatant !== use.combatant);
        return { ...record, uses: [...others, use].slice(-ACTORS_KEPT) };
      }
      if (record.uses.some(({ id }) => id === use.id)) {
        return { ...record, uses: record.uses.map(known => (known.id === use.id ? use : known)) };
      }
      const placed = record.turns.some(turn => sameTurn(turn, use.turn));
      return placed ? { ...record, uses: [...record.uses, use] } : record;
    }
    case 'retract':
      return { ...record, uses: record.uses.filter(({ id }) => id !== report.id) };
    case 'spending': {
      const { source, combatant } = report.spending;
      const others = record.spending.filter(known => known.source !== source || known.combatant !== combatant);
      return { ...record, spending: [...others, report.spending] };
    }
    case 'run': {
      const { run } = report;
      const runs = [...record.runs.filter(({ actor }) => actor !== run.actor), run];
      return { ...record, runs: run.round === NO_TURN.round ? runs.slice(-ACTORS_KEPT) : runs };
    }
  }
}

/**
 * What a combatant did since its latest turn began, which is the span of what it can spend.
 * @param record - The record
 * @param combatant - The combatant's ID
 * @returns Its uses, in order, and whether earlier ones may be missing
 */
export function sinceLatestTurn(record: CombatRecord, combatant: string): { uses: RecordedUse[]; partial: boolean } {
  const start = record.turns.findLastIndex(turn => turn.combatant === combatant);
  const span = record.turns.slice(Math.max(start, 0));
  return {
    uses: record.uses.filter(use => use.combatant === combatant && span.some(turn => sameTurn(turn, use.turn))),
    partial: start === -1 && !record.complete,
  };
}
