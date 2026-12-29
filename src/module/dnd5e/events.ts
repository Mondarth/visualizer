import type { PlaySource } from '@module/events/catalogue';
import type { DomainEvent } from '@module/model/definition';
import { didHit } from './card-reading';
import type { Dnd5eMessage } from './types';

/** The chat messages that show something happening, by type. */
const SHOWN_BY: Partial<Record<string, DomainEvent>> = {
  usage: 'activity.use',
  attack: 'roll.attack',
  save: 'roll.save',
};

/**
 * Leave out what is not known, so that a guard reading it is answered with `unknown`.
 * @param data - The values
 * @returns Those that are known
 */
export const known = (data: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined && value !== null));

/**
 * Read what the messages of an activity have in common.
 * @param message - The message
 * @returns The values that are known
 */
export const activityData = (message: Dnd5eMessage): Record<string, unknown> => {
  const { system } = message;
  return known({ item: system.item?.uuid, activity: system.activity?.id, activation: system.activation?.type });
};

/**
 * Read what a roll's message says of the roll.
 * @param message - The message
 * @returns The values that are known
 */
function rollData(message: Dnd5eMessage): Record<string, unknown> {
  const [roll] = message.rolls;
  const { type, system } = message;
  if (type === 'attack') {
    return known({ total: roll?.total, critical: roll?.isCritical, hit: didHit(message) });
  }
  if (type !== 'save') return {};
  // Without a DC, dnd5e would call it a failure.
  const decided = typeof roll?.options?.target === 'number' ? roll.isSuccess : undefined;
  return known({ total: roll?.total, ability: system.ability, dc: roll?.options?.target, success: decided });
}

/** What dnd5e shows: activities, rolls and areas in documents, and damage in a hook that follows from one. */
export const dnd5eEvents: PlaySource = {
  id: 'dnd5e',
  start: announce => {
    Hooks.on('createChatMessage', document => {
      const message = document as unknown as Dnd5eMessage;
      const event = SHOWN_BY[message.type];
      const subject = event && message.getAssociatedActor()?.uuid;
      if (!event || !subject) return;
      announce({
        event,
        subject,
        targets: (message.system.targets ?? []).map(({ actor }) => actor),
        card: message.system.origin?.id ?? message.id,
        certainty: 'recorded',
        ref: message.uuid,
        data: { ...activityData(message), ...rollData(message) },
      });
    });
    Hooks.on('dnd5e.damageActor', (actor, { total }) => {
      if (!actor.uuid) return;
      announce({
        event: 'damage.taken',
        subject: actor.uuid,
        targets: [],
        certainty: 'recorded',
        ref: 'dnd5e.damageActor',
        data: { amount: -total },
      });
    });
    Hooks.on('createRegion', region => {
      const flags = region.flags as { dnd5e?: { item?: string } };
      const item = flags.dnd5e?.item;
      const owner = item ? (fromUuidSync(item) as { actor?: { uuid: string } | null } | null)?.actor : undefined;
      if (!owner) return;
      announce({
        event: 'area.placed',
        subject: owner.uuid,
        targets: [],
        certainty: 'recorded',
        ref: 'createRegion',
        data: { item },
      });
    });
  },
};
