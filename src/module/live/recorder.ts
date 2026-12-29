import { log } from '@module/lib/logger';
import type { RecordStore } from './ports';
import type { TurnReport } from './record';
import { applyReport, emptyRecord } from './record';

/**
 * Keeps the records, on the one client that is responsible for them. Reports are applied in the order they arrive;
 * those that arrive while a record is being written are written together.
 */
export class Recorder {
  readonly #store: RecordStore;
  #pending: { combat: string; report: TurnReport }[] = [];
  #writing = false;

  /**
   * Create a recorder.
   * @param store - Where to keep the records
   */
  constructor(store: RecordStore) {
    this.#store = store;
  }

  /**
   * Take in a report.
   * @param combat - The ID of the combat it is about
   * @param report - The report
   */
  add(combat: string, report: TurnReport): void {
    this.#pending.push({ combat, report });
    if (!this.#writing) void this.#write();
  }

  async #write(): Promise<void> {
    this.#writing = true;
    while (this.#pending.length > 0) {
      const batch = Map.groupBy(this.#pending, ({ combat }) => combat);
      this.#pending = [];
      for (const [combat, reports] of batch) {
        const before = this.#store.read(combat);
        const after = reports.reduce((record, { report }) => applyReport(record, report), before ?? emptyRecord());
        if (JSON.stringify(after) === JSON.stringify(before)) continue;
        try {
          await this.#store.write(combat, after);
        } catch (error) {
          log.error('Could not record the turn', error);
        }
      }
    }
    this.#writing = false;
  }
}
