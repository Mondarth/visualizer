import { MODULE_ID } from '@module/lib/constants';
import { log } from '@module/lib/logger';
import type { RecordStore, ReportChannel } from './ports';
import type { TurnReport } from './record';

const QUERY = `${MODULE_ID}.report`;

const REPORT_TYPES = new Set(['turn', 'use', 'retract', 'spending']);

/** The part of Foundry's register of queries that is used here. Its handlers are not typed for modules' own queries. */
type Queries = Record<string, (data: unknown) => unknown>;

/**
 * Check that something another client sent is a report.
 * @param data - What was sent
 * @returns Whether it is
 */
function isMessage(data: unknown): data is { combat: string; report: TurnReport } {
  if (typeof data !== 'object' || data === null) return false;
  const { combat, report } = data as { combat?: unknown; report?: { type?: unknown } | null };
  return typeof combat === 'string' && typeof report?.type === 'string' && REPORT_TYPES.has(report.type);
}

/**
 * Sends reports to the active GM's client alone, with Foundry's own user queries. Without a GM nothing is recorded.
 */
export const gmChannel: ReportChannel = {
  send: (combat, report) => {
    const gm = game.users?.activeGM;
    if (!gm) return;
    const message = { combat, report };
    if (gm.isSelf) {
      (CONFIG.queries as unknown as Queries)[QUERY]?.(message);
      return;
    }
    const query = gm.query.bind(gm) as unknown as (name: string, data: unknown) => Promise<unknown>;
    query(QUERY, message).catch((error: unknown) => {
      log.warn('Could not report to the GM', error);
    });
  },
  receive: handler => {
    (CONFIG.queries as unknown as Queries)[QUERY] = data => {
      // Only the GM in charge keeps the record, even if a report was on its way as that changed.
      if (!game.user?.isActiveGM || !isMessage(data)) return false;
      handler(data.combat, data.report);
      return true;
    };
  },
};

/**
 * Find a combat.
 * @param combat - Its ID
 * @returns The combat, or `undefined` if it was deleted
 */
const findCombat = (combat: string) => game.combats?.find(({ id }) => id === combat);

/** Keeps the record in a flag of the combat, which Foundry sends to every client, and deletes with the combat. */
export const combatFlagStore: RecordStore = {
  read: combat => {
    const record = findCombat(combat)?.getFlag(MODULE_ID, 'record');
    // Whatever another version of this module wrote is of no use.
    return record?.version === 2 ? record : undefined;
  },
  write: async (combat, record) => {
    // Lists are replaced whole, and every property is always present, so nothing of the old record is left behind.
    await findCombat(combat)?.setFlag(MODULE_ID, 'record', record);
  },
};
