import type { Dnd5eActor } from './types';

/** Why an actor can take no actions, Bonus Actions or Reactions. */
export type Incapacity = 'incapacitated' | 'dead' | 'down';

/**
 * Find out whether something keeps an actor from acting. dnd5e does not count the dead as Incapacitated, and sets no
 * condition at 0 Hit Points unless it is told to, although whoever is there is either dead or Unconscious.
 * @param actor - The actor
 * @returns The reason, or `undefined` if it can act
 */
export function incapacityOf(actor: Dnd5eActor): Incapacity | undefined {
  if (actor.statuses?.has('dead')) return 'dead';
  if (actor.statuses?.has('incapacitated')) return 'incapacitated';
  const { value, max } = actor.system.attributes?.hp ?? {};
  // Without a maximum, its Hit Points were never filled in.
  return typeof value === 'number' && value <= 0 && (max ?? 0) > 0 ? 'down' : undefined;
}
