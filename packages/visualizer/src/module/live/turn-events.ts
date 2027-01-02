import type { Observation } from '@module/model/runtime';
import type { TurnEvent } from '@module/api/turns';
import type { RecordStore } from './ports';
import type { TurnReport } from './record';

/** What is read of a token that moved. */
interface MovedToken {
  actor: { uuid: string } | null;
  movementHistory: readonly { movementId: string }[];
}

/**
 * Record what happens to whoever's turn it is, on the client that keeps the record.
 * @param store - Holds the records
 * @param recorded - Finds what the game system has recorded
 * @param add - Adds to the record of a combat
 * @returns What to tell of everything that happens
 */
export function recordTurnEvents(
  store: RecordStore,
  recorded: () => readonly TurnEvent[],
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
    const ofMoves = recorded().flatMap(({ event, ofMove }) => (ofMove ? event : []));
    for (const { id, event, combatant } of store.read(combat.id)?.events ?? []) {
      if (ofMoves.includes(event) && combatant === turn.id && !left.has(id)) add(combat.id, { type: 'retract', id });
    }
  });

  return ({ event, subject, card, provenance, moment }) => {
    if (!game.user?.isActiveGM || !moment || !recorded().some(known => known.event === event)) return;
    if (game.combat?.combatant?.actor?.uuid !== subject) return;
    const { combat, round, combatant } = moment;
    const id = card ?? provenance.ref;
    add(combat, {
      type: 'event',
      event: { id, event, combatant, turn: { round, combatant } },
    });
  };
}
