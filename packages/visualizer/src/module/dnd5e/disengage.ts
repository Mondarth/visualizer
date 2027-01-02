import type { Listen } from '@module/api/listeners';
import type { Announce } from '@module/events/catalogue';
import type { DomainEvent } from '@module/model/definitions/vocabulary-5e';
import type { Dnd5eMessage } from './types';

/** What dnd5e gives its own activities for it. It stays the same in every language. */
const ICON = 'action/disengage.svg';

const isNamed = (name: string | undefined): boolean => /\bdisengage/i.test(name ?? '');

/**
 * Tell whether using something is taking the Disengage action. dnd5e has no item or property for it: it only is one of several
 * activities, such as of Cunning Action.
 * @param message - The card of what was used
 * @returns Whether it is
 */
export function isDisengage(message: Dnd5eMessage): boolean {
  const activity = message.getAssociatedActivity();
  const item = message.getAssociatedItem();
  return (
    /^disengage\b/.test(item?.system.identifier ?? '') ||
    isNamed(activity?.name) ||
    activity?.img?.endsWith(ICON) === true
  );
}

/**
 * Announce that somebody disengages: by something used, or by the effect for it, which a GM can apply by hand.
 * @param announce - Passes on what happened
 * @param listen - Listens to Foundry's hooks
 */
export function watchDisengage(announce: Announce<DomainEvent>, listen: Listen): void {
  const tell = (subject: string, ref: string, card?: string): void => {
    const event = 'disengage';
    announce({
      event,
      subject,
      targets: [],
      certainty: 'recorded',
      ref,
      data: {},
      ...(card !== undefined && { card }),
    });
  };
  listen('createChatMessage', document => {
    const message = document as unknown as Dnd5eMessage;
    const subject = message.type === 'usage' && isDisengage(message) && message.getAssociatedActor()?.uuid;
    if (subject) tell(subject, message.uuid, message.id);
  });
  listen('createActiveEffect', document => {
    const { name, img, active, parent, uuid } = document as unknown as {
      name: string;
      img?: string | null;
      active: boolean;
      uuid: string;
      parent: { documentName: string; uuid: string } | null;
    };
    if (!active || parent?.documentName !== 'Actor') return;
    if (/^disengaged$/i.test(name) || img?.endsWith(ICON)) tell(parent.uuid, uuid);
  });
}
