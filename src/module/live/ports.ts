import type { OUTSIDE, CombatRecord, RecordedUse, TurnReport } from './record';

/** Carries reports from the client that observed something to the one that keeps the record. */
export interface ReportChannel {
  /** Send a report about a combat. */
  send: (combat: string, report: TurnReport) => void;
  /** Handle the reports that reach this client. */
  receive: (handler: (combat: string, report: TurnReport) => void) => void;
}

/** Holds the record of each combat, and of what is done outside combat, where every client can read it. */
export interface RecordStore {
  read: (combat: string) => CombatRecord | undefined;
  write: (combat: string, record: CombatRecord) => Promise<void>;
}

/** What a source works with. */
export interface Sink {
  /** Report something about the current combat, or about what is done outside combat. */
  report: (report: TurnReport, place?: typeof OUTSIDE) => void;
  /** What is recorded of the current combat and outside combat, for picking up where the source left off before a reload. */
  recorded: () => RecordedUse[];
}

/**
 * Observes play in one particular way, such as through dnd5e's chat cards, and reports it in this module's terms. Each
 * thing that happens must be reported by one client only: the one that did it.
 */
export interface Source {
  /** The ID of the package it reads. */
  id: string;
  /** Whether that package is there to be read. */
  isAvailable: () => boolean;
  start: (sink: Sink) => void;
}
