import type {
  RecordedEvent,
  RecordedRun,
  RecordedSpending,
  RecordedUse,
  Turn,
  TurnReport,
} from '@mondarth/visualizer-api';
import { NO_TURN, sameTurn } from '@mondarth/visualizer-api';
import type { OutsideRules, OutsideSpending } from '@module/outside/rules';
import { addSpending, DEFAULT_RULES, isAllowed } from '@module/outside/rules';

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
  // Something already counted does not count again as it goes on, even if the GM gave the limit back since.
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
): { uses: RecordedUse[]; events: string[]; partial: boolean } {
  const start = record.turns.findLastIndex(turn => turn.combatant === combatant);
  const span = record.turns.slice(Math.max(start, 0));
  const own = record.turns[start];
  return {
    events: (record.events ?? []).flatMap(({ event, turn }) => (own && sameTurn(turn, own) ? event : [])),
    uses: record.uses.filter(use => use.combatant === combatant && span.some(turn => sameTurn(turn, use.turn))),
    partial: start === -1 && !record.complete,
  };
}
