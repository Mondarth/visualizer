import type { Wait } from '@module/model/definition';
import type { Budget, DomainEvent } from '@module/model/definitions/vocabulary-5e';
import type { Run } from '@module/model/runtime';
import type { OutsideRules, OutsideSpending, OutsideTraits } from '@module/outside/rules';
import { addSpending, DEFAULT_RULES, isAllowed } from '@module/outside/rules';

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
  /** What the chart of the turn can hear. */
  event: Extract<DomainEvent, 'disengage' | 'reach.left'>;
  combatant: string;
  turn: Turn;
}

/** How much a source knows a combatant to have spent. */
export interface RecordedSpending {
  source: string;
  combatant: string;
  budgets: Partial<Record<Budget, number>>;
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

/** What is known of a combat's recent turns. */
export interface CombatRecord {
  version: 2;
  /** Whether it goes back to the start of the combat, or as far as records are kept. */
  complete: boolean;
  turns: Turn[];
  uses: RecordedUse[];
  /** What happened besides, in order. Absent, if nothing did. */
  events?: RecordedEvent[];
  spending: RecordedSpending[];
  /** Of each actor the latest, and those before it that something still lasts of. */
  runs: RecordedRun[];
  /** What actors spent of the limit that the GM set. Only outside combat. */
  spent?: OutsideSpending[];
}

/** How many rounds to keep: the current one, and the one before, in which most combatants had their latest turn. */
const ROUNDS_KEPT = 2;

/** Of how many actors to keep what they did outside combat, where no turn comes round to clear it. */
const ACTORS_KEPT = 20;

/** How many runs to keep, besides the latest of each actor, for what still lasts of them. */
const LASTING_KEPT = 20;

/**
 * Add a run to others, or replace it as it goes on.
 * @param runs - The runs so far, oldest first
 * @param run - The run
 * @returns The latest run of each actor, and those before it that something still lasts of
 */
export function keepRun<T extends RecordedRun>(runs: readonly T[], run: T): T[] {
  const isSame = ({ actor, card, casting }: T): boolean =>
    actor === run.actor && (card === run.card || (casting !== undefined && casting === run.casting));
  if (runs.some(isSame)) return runs.map(known => (isSame(known) ? run : known));
  const kept = [...runs.filter(({ actor, lasting }) => actor !== run.actor || lasting === 'ongoing'), run];
  const isLatest = (known: T): boolean => kept.findLast(({ actor }) => actor === known.actor) === known;
  const excess = kept.filter(known => !isLatest(known)).slice(0, -LASTING_KEPT);
  return kept.filter(known => !excess.includes(known));
}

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
  const { events, ...rest } = base;
  const kept = events?.filter(event => turns.some(known => sameTurn(known, event.turn))) ?? [];
  return {
    ...rest,
    ...(kept.length > 0 && { events: kept }),
    turns,
    uses: base.uses.filter(use => turns.some(known => sameTurn(known, use.turn))),
    // Everything is regained at the start of one's own turn.
    spending: base.spending.filter(({ combatant }) => combatant !== turn.combatant),
    runs: base.runs.filter(({ round, lasting }) => lasting === 'ongoing' || round > turn.round - ROUNDS_KEPT),
  };
}

/**
 * Add something used outside combat to the record of that. What was judged by the GM's rules once stays so, whatever becomes of
 * the rules.
 * @param record - The record so far
 * @param use - What was used, in place of what its actor used before
 * @param rules - The rules
 * @returns The new record
 */
function useOutside(record: CombatRecord, use: RecordedUse, rules: OutsideRules): CombatRecord {
  const { spent = [] } = record;
  const known = record.uses.find(({ id }) => id === use.id);
  const others = record.uses.filter(({ combatant }) => combatant !== use.combatant);
  // What was refused is recorded too, as it still is the latest of its actor.
  const refused = known ? known.refused === true : !isAllowed(rules, spent, use);
  const uses = [...others, refused ? { ...use, refused } : use].slice(-ACTORS_KEPT);
  // Something already counted does not count again as it goes on, even if the GM gave the Action back since.
  const counted = known !== undefined && known.kind !== 'begun';
  const after = refused || counted ? spent : addSpending(rules, spent, use);
  return { ...record, uses, ...(after.length > 0 && { spent: after }) };
}

/**
 * Add a report to a record.
 * @param record - The record so far
 * @param report - The report
 * @param rules - What the GM allows outside combat
 * @returns The new record
 */
export function applyReport(
  record: CombatRecord,
  report: TurnReport,
  rules: OutsideRules = DEFAULT_RULES,
): CombatRecord {
  switch (report.type) {
    case 'turn':
      return beginTurn(record, report.turn, report.first);
    case 'use': {
      const { use } = report;
      if (sameTurn(use.turn, NO_TURN)) return useOutside(record, use, rules);
      if (record.uses.some(({ id }) => id === use.id)) {
        return { ...record, uses: record.uses.map(known => (known.id === use.id ? use : known)) };
      }
      const placed = record.turns.some(turn => sameTurn(turn, use.turn));
      return placed ? { ...record, uses: [...record.uses, use] } : record;
    }
    case 'event': {
      const { event } = report;
      const { events = [], turns } = record;
      const isKnown = events.some(({ id, event: kind }) => id === event.id && kind === event.event);
      const placed = turns.some(turn => sameTurn(turn, event.turn));
      return isKnown || !placed ? record : { ...record, events: [...events, event] };
    }
    case 'retract': {
      const { events } = record;
      return {
        ...record,
        uses: record.uses.filter(({ id }) => id !== report.id),
        ...(events && { events: events.filter(({ id }) => id !== report.id) }),
      };
    }
    case 'spending': {
      const { source, combatant } = report.spending;
      const others = record.spending.filter(known => known.source !== source || known.combatant !== combatant);
      return { ...record, spending: [...others, report.spending] };
    }
    case 'run': {
      const { run } = report;
      const runs = keepRun(record.runs, run);
      if (run.round !== NO_TURN.round) return { ...record, runs };
      const actors = [...new Set(runs.map(({ actor }) => actor).toReversed())].slice(0, ACTORS_KEPT);
      return { ...record, runs: runs.filter(({ actor }) => actors.includes(actor)) };
    }
  }
}

/**
 * What a combatant did since its latest turn began, which is the span of what it can spend.
 * @param record - The record
 * @param combatant - The combatant's ID
 * @returns Its uses and what happened in its turn besides, in order, and whether earlier ones may be missing
 */
export function sinceLatestTurn(
  record: CombatRecord,
  combatant: string,
): { uses: RecordedUse[]; events: RecordedEvent['event'][]; partial: boolean } {
  const start = record.turns.findLastIndex(turn => turn.combatant === combatant);
  const span = record.turns.slice(Math.max(start, 0));
  const own = record.turns[start];
  return {
    events: (record.events ?? []).flatMap(({ event, turn }) => (own && sameTurn(turn, own) ? event : [])),
    uses: record.uses.filter(use => use.combatant === combatant && span.some(turn => sameTurn(turn, use.turn))),
    partial: start === -1 && !record.complete,
  };
}
