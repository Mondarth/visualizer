import type { Listen } from '@module/api/listeners';
import type { Announce } from '@module/events/catalogue';
import type { DomainEvent } from '@module/model/definitions/vocabulary-5e';
import { MODULE_ID } from '@module/lib/constants';
import { cardOf } from './card-reading';
import type { Dnd5eActor, Dnd5eMessage } from './types';

/** What the client that applies damage adds to the change of Hit Points. */
interface Note {
  /** The UUID of the message with the damage: its roll, or the card of the activity. */
  message: string;
  card: string;
  amount: number;
  /** Whether the actor is left with all of its Hit Points. */
  full?: true;
}

type HitPoints = Partial<Record<'value' | 'temp' | 'tempmax', unknown>>;

/**
 * Tell whether a change of Hit Points is the one that dnd5e, or midi-qol, announced.
 * @param changed - The change
 * @param announced - What was announced, by path
 * @returns Whether it is
 */
const isSame = (changed: HitPoints, announced: Record<string, unknown>): boolean =>
  Object.entries(changed).every(([key, value]) => announced[`system.attributes.hp.${key}`] === value);

/**
 * Announce damage that is applied from a chat message. dnd5e tells only the client that applies it which message that is, so
 * this client passes it on as an option of the update, which reaches every client together with the Hit Points. midi-qol calls
 * the same hooks as dnd5e.
 * @param announce - Passes on what happened
 * @param listen - Listens to Foundry's hooks
 */
export function watchAppliedDamage(announce: Announce<DomainEvent>, listen: Listen): void {
  /** What is about to be applied on this client, by the UUID of the actor. */
  const pending = new Map<string | null, { note: Note; updates: Record<string, unknown> }>();

  listen('dnd5e.preApplyDamage', (actor, amount, updates, options) => {
    const message = options.originatingMessage as Dnd5eMessage | undefined;
    pending.delete(actor.uuid);
    if (!message) return;
    const { max, effectiveMax } = (actor as unknown as Dnd5eActor).system.attributes?.hp ?? {};
    const most = effectiveMax ?? max;
    const left = updates['system.attributes.hp.value'];
    const isFull = typeof most === 'number' && typeof left === 'number' && left >= most;
    const note: Note = { message: message.uuid, card: cardOf(message), amount, ...(isFull && { full: true }) };
    pending.set(actor.uuid, { note, updates });
  });
  listen('preUpdateActor', (actor, changed, options) => {
    const found = pending.get(actor.uuid);
    const { hp } = (changed.system as { attributes?: { hp?: HitPoints } } | undefined)?.attributes ?? {};
    if (!found || !hp || !isSame(hp, found.updates)) return;
    Object.assign(options, { [MODULE_ID]: found.note });
    pending.delete(actor.uuid);
  });
  // Nothing is updated if the damage changes nothing.
  listen('dnd5e.applyDamage', actor => {
    pending.delete(actor.uuid);
  });
  listen('updateActor', (actor, _changed, options) => {
    const { [MODULE_ID]: note } = options as { [MODULE_ID]?: Note };
    if (!note || !actor.uuid) return;
    const { card, message, amount, full } = note;
    announce({
      event: 'damage.applied',
      subject: actor.uuid,
      targets: [],
      card,
      certainty: 'recorded',
      ref: 'updateActor',
      data: { message, amount, ...(full && { full }) },
    });
  });
}
