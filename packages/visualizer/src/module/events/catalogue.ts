import type { Listen } from '@module/api/listeners';
import type { DomainEvent } from '@module/model/definitions/vocabulary-5e';
import type { CombatMoment, Observation } from '@module/model/runtime';

/** What a source announces. The catalogue adds when it happened, unless the source knows better. */
export type Announcement = Omit<Observation, 'provenance' | 'event'> & { event: DomainEvent; ref: string };

/** Passes on that something happened. */
export type Announce = (announcement: Announcement) => void;

/**
 * Recognizes what happens in play from the signals of one package. Only signals that reach every client are used, so that
 * whichever client watches learns the same, whoever did it. An event must be announced by one source alone.
 */
export interface PlaySource {
  /** The package whose signals it reads. */
  id: string;
  /** Begin. Whatever it listens to has to go through `listen`, so that it can be stopped. */
  start: (announce: Announce, listen: Listen) => void;
}

/** What is read of a combat. */
export type CombatTurns = Pick<Combat.Implementation, 'id' | 'started' | 'round' | 'combatant' | 'turns'>;

/**
 * Find the turn being taken in a combat.
 * @param combat - The combat, if there is one
 * @returns The turn, or `undefined` before it has started
 */
export function momentOf(combat: CombatTurns | null | undefined): CombatMoment | undefined {
  if (!combat?.started || !combat.id || !combat.combatant?.id) return undefined;
  return { combat: combat.id, round: combat.round, combatant: combat.combatant.id };
}

/**
 * Start naming what happens in play.
 * @param sources - Recognize what happens
 * @param heard - Told of everything, in the order it reached this client
 * @param listen - Listens to Foundry's hooks
 */
export function startCatalogue(
  sources: readonly PlaySource[],
  heard: (observation: Observation) => void,
  listen: Listen,
): void {
  for (const { id, start } of sources) {
    start(({ ref, ...announcement }) => {
      const moment = announcement.moment ?? momentOf(game.combat);
      heard({ ...announcement, provenance: { origin: id, ref }, ...(moment && { moment }) });
    }, listen);
  }
}
