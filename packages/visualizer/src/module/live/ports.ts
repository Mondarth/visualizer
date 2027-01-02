import type { TurnReport } from '@mondarth/visualizer-api';
import type { CombatRecord } from './record';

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
