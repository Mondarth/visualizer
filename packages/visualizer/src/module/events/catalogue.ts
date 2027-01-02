import type { Listen } from '@module/api/listeners';
import { log } from '@module/lib/logger';
import type { CombatMoment, Observation } from '@module/model/runtime';
import type { EventEntry } from '@module/model/vocabulary';

/**
 * What a source announces. The catalogue adds when it happened, unless the source knows better. A source can name the events that it
 * knows of, for the compiler to check them.
 */
export type Announcement<Event extends string = string> = Omit<Observation, 'provenance' | 'event'> & {
  event: Event;
  ref: string;
};

/** Passes on that something happened. */
export type Announce<Event extends string = string> = (announcement: Announcement<Event>) => void;

/**
 * Recognizes what happens in play from the signals of one package. Only signals that reach every client are used, so that
 * whichever client watches learns the same, whoever did it. An event must be announced by one source alone.
 */
export interface PlaySource<Event extends string = string> {
  /** The package whose signals it reads. */
  id: string;
  /** Begin. Whatever it listens to has to go through `listen`, so that it can be stopped. */
  start: (announce: Announce<Event>, listen: Listen) => void;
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
 * @param events - What the game system has names for. Nothing else is passed on, as no chart can follow it
 */
export function startCatalogue(
  sources: readonly PlaySource[],
  heard: (observation: Observation) => void,
  listen: Listen,
  events: readonly EventEntry[],
): void {
  const names = new Set(events.map(({ id }) => id));
  const unknown = new Set<string>();
  for (const { id, start } of sources) {
    start(({ ref, ...announcement }) => {
      const { event } = announcement;
      if (!names.has(event)) {
        if (!unknown.has(event)) log.warn(`${id} announces ${event}, which the game system has no name for.`);
        unknown.add(event);
        return;
      }
      const moment = announcement.moment ?? momentOf(game.combat);
      heard({ ...announcement, provenance: { origin: id, ref }, ...(moment && { moment }) });
    }, listen);
  }
}
