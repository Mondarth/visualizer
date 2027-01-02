import type { Listen } from '@module/api/listeners';
import type { CombatMoment } from '@module/model/runtime';
import type { EventEntry } from '@module/model/vocabulary';
import type { Announce, CombatTurns, PlaySource } from './catalogue';
import { momentOf } from './catalogue';

/** An active effect, as far as it is read here. */
interface Effect {
  uuid: string;
  name: string;
  active: boolean;
  statuses: ReadonlySet<string>;
  duration: { expired?: boolean; remaining?: number | null };
  origin?: string | null;
  system?: { origin?: { effect?: string | null; message?: string | null } | null };
  _stats?: { duplicateSource?: string | null; compendiumSource?: string | null };
  parent: { documentName: string; uuid: string; effects: Iterable<Effect> } | null;
}

/** What a change to an active effect can contain. */
interface EffectChange {
  disabled?: boolean;
  duration?: { expired?: boolean };
  system?: { origin?: { message?: string | null } | null };
}

/** A turn, and the actor whose it is. */
interface SeenTurn {
  moment: CombatMoment;
  subject: string | null | undefined;
}

/**
 * Find the turn being taken in a combat.
 * @param combat - The combat
 * @returns The turn, or `undefined` if there is none
 */
function turnOf(combat: CombatTurns): SeenTurn | undefined {
  const moment = momentOf(combat);
  return moment && { moment, subject: combat.combatant?.actor?.uuid };
}

/**
 * Work out whether a turn comes before another: then the GM went back, and nothing ends or starts.
 * @param now - The turn
 * @param before - The other
 * @param combat - The combat of both
 * @returns Whether it does
 */
function isEarlier(now: CombatMoment, before: CombatMoment, combat: CombatTurns): boolean {
  if (now.round !== before.round) return now.round < before.round;
  const order = combat.turns.map(({ id }) => id);
  return order.indexOf(now.combatant) < order.indexOf(before.combatant);
}

/**
 * Announce turns as they end and start. Foundry's `combatTurnChange` is not enough by itself: it comes late to the active
 * GM's client, and names the wrong turns if several pass quickly. So this compares with the last turn seen in the combat.
 * @param announce - Passes on what happened
 * @param listen - Listens to Foundry's hooks
 */
function watchTurns(announce: Announce, listen: Listen): void {
  const seen = new Map<string | null, SeenTurn | undefined>();
  game.combats?.forEach(combat => {
    seen.set(combat.id, turnOf(combat));
  });

  const tell = (event: 'turn.end' | 'turn.start', { moment, subject }: SeenTurn): void => {
    if (!subject) return;
    announce({ event, subject, targets: [], certainty: 'recorded', ref: 'updateCombat', moment, data: {} });
  };
  const notice = (combat: CombatTurns): void => {
    const now = turnOf(combat);
    const before = seen.get(combat.id);
    seen.set(combat.id, now);
    if (!now) return;
    if (before) {
      const { round, combatant } = before.moment;
      if (now.moment.round === round && now.moment.combatant === combatant) return;
      if (isEarlier(now.moment, before.moment, combat)) return;
      tell('turn.end', before);
    }
    tell('turn.start', now);
  };
  listen('updateCombat', notice);
  // Turns also change as a combatant is removed.
  listen('combatTurnChange', notice);
  listen('deleteCombat', combat => {
    seen.delete(combat.id);
  });
}

/**
 * Announce effects on actors, and the conditions they bring.
 * @param announce - Passes on what happened
 * @param listen - Listens to Foundry's hooks
 * @param named - The events that the game system has for conditions, by the ID of the condition
 */
function watchEffects(announce: Announce, listen: Listen, named: ReadonlyMap<string, string>): void {
  const tell = (event: string, effect: Effect, ref: string, data: object = {}): void => {
    if (effect.parent?.documentName !== 'Actor') return;
    announce({
      event,
      subject: effect.parent.uuid,
      targets: [],
      certainty: 'recorded',
      ref,
      data: {
        effect: effect.uuid,
        name: effect.name,
        statuses: [...effect.statuses],
        // The UUID of the message that it was applied from.
        ...(effect.system?.origin?.message && { message: effect.system.origin.message }),
        // The effect it was copied from, or the item it belongs to. Which of these is filled in depends on who applied it.
        sources: [
          effect.system?.origin?.effect,
          effect.origin,
          effect._stats?.duplicateSource,
          effect._stats?.compendiumSource,
        ].filter(Boolean),
        ...data,
      },
    });
  };
  const applied = (effect: Effect, ref: string): void => {
    if (!effect.active) return;
    tell('effect.applied', effect, ref);
    const others = [...(effect.parent?.effects ?? [])].filter(({ uuid, active }) => active && uuid !== effect.uuid);
    for (const status of effect.statuses) {
      const own = named.get(status);
      if (own !== undefined) tell(own, effect, ref);
      // A condition that another effect brings already is not gained again.
      else if (!others.some(({ statuses }) => statuses.has(status))) tell('status.gained', effect, ref, { status });
    }
  };

  listen('createActiveEffect', document => {
    applied(document as unknown as Effect, 'createActiveEffect');
  });
  listen('updateActiveEffect', (document, changed) => {
    const effect = document as unknown as Effect;
    const { disabled, duration, system } = changed as EffectChange;
    if (duration?.expired) tell('duration.expired', effect, 'updateActiveEffect');
    if (disabled === true) tell('effect.removed', effect, 'updateActiveEffect');
    if (disabled === false) applied(effect, 'updateActiveEffect');
    // An effect that is there already is not made again, but starts anew.
    else if (system?.origin?.message && effect.active) tell('effect.applied', effect, 'updateActiveEffect');
  });
  listen('deleteActiveEffect', document => {
    const effect = document as unknown as Effect;
    const { expired, remaining } = effect.duration;
    // Foundry can be set to delete what expires, instead of marking it first.
    if (!expired && typeof remaining === 'number' && remaining <= 0) {
      tell('duration.expired', effect, 'deleteActiveEffect');
    }
    tell('effect.removed', effect, 'deleteActiveEffect');
  });
}

/**
 * Name what Foundry itself shows: turns, movement and effects.
 * @param events - What the game system has names for, as some conditions have an event of their own
 * @returns The source
 */
export const createFoundryEvents = (events: readonly EventEntry[]): PlaySource => ({
  id: 'foundry',
  start: (announce, listen) => {
    watchTurns(announce, listen);
    const statuses = new Map(events.flatMap(({ id, status }) => (status === undefined ? [] : [[status, id] as const])));
    watchEffects(announce, listen, statuses);
    listen('moveToken', (token, movement) => {
      const { distance } = movement.passed;
      const subject = token.actor?.uuid;
      if (!subject || !(distance > 0)) return;
      announce({
        event: 'movement',
        subject,
        targets: [],
        certainty: 'recorded',
        ref: 'moveToken',
        data: { distance },
      });
    });
  },
});
