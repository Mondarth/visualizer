import type { Observation } from '@module/model/runtime';
import type { RecordStore } from './ports';
import type { RecordedEvent, TurnReport } from './record';

/** What is recorded of a turn besides what was used in it. */
const RECORDED: readonly string[] = ['disengage', 'reach.left'] satisfies RecordedEvent['event'][];

/** What is read of a token that moved. */
interface MovedToken {
  actor: { uuid: string } | null;
  movementHistory: readonly { movementId: string }[];
}

/**
 * Record what happens to whoever's turn it is, on the client that keeps the record.
 * @param store - Holds the records
 * @param add - Adds to the record of a combat
 * @returns What to tell of everything that happens
 */
export function recordTurnEvents(
  store: RecordStore,
  add: (combat: string, report: TurnReport) => void,
): (observation: Observation) => void {
  // A move that is undone is gone from the history of the token.
  Hooks.on('moveToken', (document, movement) => {
    const { combat } = game;
    const token = document as unknown as MovedToken;
    const turn = combat?.combatant;
    if (!game.user?.isActiveGM || movement.method !== 'undo' || !combat?.id || !turn) return;
    if (!token.actor || turn.actor?.uuid !== token.actor.uuid) return;
    const left = new Set(token.movementHistory.map(({ movementId }) => movementId));
    for (const { id, event, combatant } of store.read(combat.id)?.events ?? []) {
      if (event === 'reach.left' && combatant === turn.id && !left.has(id)) add(combat.id, { type: 'retract', id });
    }
  });

  return ({ event, subject, card, provenance, moment }) => {
    if (!game.user?.isActiveGM || !moment || !RECORDED.includes(event)) return;
    if (game.combat?.combatant?.actor?.uuid !== subject) return;
    const { combat, round, combatant } = moment;
    const id = card ?? provenance.ref;
    add(combat, {
      type: 'event',
      event: { id, event: event as RecordedEvent['event'], combatant, turn: { round, combatant } },
    });
  };
}
