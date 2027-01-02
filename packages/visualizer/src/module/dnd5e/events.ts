import type { Listen } from '@module/api/listeners';
import type { Announce, PlaySource } from '@module/events/catalogue';
import { MODULE_ID } from '@module/lib/constants';
import { log } from '@module/lib/logger';
import type { DamagePart } from '@module/dnd5e/compare/evidence';
import type { DomainEvent } from '@module/model/definitions/vocabulary-5e';
import { budgetEachTurn, budgetFor } from '@module/model/definitions/vocabulary-5e';
import { watchAppliedDamage } from './applied-damage';
import { cardOf, didHit, isHidden } from './card-reading';
import { watchConcentration } from './concentration';
import { watchDisengage } from './disengage';
import { mostOf } from './healing';
import { watchCasting } from './hold-casting';
import { watchReach } from './reach';
import { isRitual } from './ritual';
import type { Dnd5eActivity, Dnd5eMessage } from './types';

/** The chat messages that show something happening, by type. */
const SHOWN_BY: Partial<Record<string, DomainEvent>> = {
  usage: 'activity.use',
  attack: 'roll.attack',
  save: 'roll.save',
  damage: 'roll.damage',
  healing: 'roll.damage',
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
  const activation = system.activation?.type;
  return known({
    item: system.item?.uuid,
    activity: system.activity?.id,
    activation,
    cost: budgetFor(activation) ?? budgetEachTurn(activation) ?? 'none',
    ritual: isRitual(message),
  });
};

/**
 * Read the damage that was rolled.
 * @param rolls - The rolls of a message, which can be about something else too
 * @returns Its parts
 */
export function damageParts(rolls: Dnd5eMessage['rolls']): DamagePart[] {
  const { DamageRoll } = CONFIG.Dice as unknown as { DamageRoll: new () => object };
  return rolls.flatMap(roll => {
    if (!(roll instanceof DamageRoll) || typeof roll.total !== 'number') return [];
    const { type, properties = [], 'midi-qol': midi } = roll.options ?? {};
    const most = type === 'healing' && roll.formula ? mostOf(roll.formula) : undefined;
    return {
      // dnd5e does not let a penalty turn damage into healing.
      amount: Math.max(0, roll.total),
      ...(type && { type }),
      properties: [...properties],
      ...(most !== undefined && { most }),
      ...(midi?.rollType === 'otherDamage' && { apart: true as const }),
    };
  });
}

/**
 * Read what a roll's message says of the roll.
 * @param message - The message
 * @returns The values that are known
 */
function rollData(message: Dnd5eMessage): Record<string, unknown> {
  const [roll] = message.rolls;
  const { type, system } = message;
  if (type === 'attack') {
    return known({
      total: roll?.total,
      critical: roll?.isCritical,
      fumble: roll?.isFumble,
      hit: didHit(message),
      mastery: roll?.options?.mastery,
    });
  }
  if (type === 'damage' || type === 'healing') {
    const { downgrade = [], ignore = {} } = system.applicationOptions ?? {};
    const special = [downgrade, ...Object.values(ignore)].some(types => [...(types ?? [])].length > 0);
    return known({ parts: damageParts(message.rolls), critical: roll?.isCritical, ...(special && { special }) });
  }
  if (type !== 'save') return {};
  // Without a DC, dnd5e would call it a failure.
  const decided = typeof roll?.options?.target === 'number' ? roll.isSuccess : undefined;
  return known({
    total: roll?.total,
    ability: system.ability,
    kind: system.type,
    dc: roll?.options?.target,
    success: decided,
  });
}

/** Targets change one by one, also where several are chosen at once. */
const SETTLE = 50;

/**
 * Announce that an activity goes on without an area, and whom its user chooses as targets. dnd5e keeps to itself that no area
 * was placed, so the client that used the activity marks its card, which reaches every client.
 * @param announce - Passes on what happened
 * @param listen - Listens to Foundry's hooks
 */
function watchTargeting(announce: Announce<DomainEvent>, listen: Listen): void {
  /** The latest card of each user, by the user's ID. */
  const cards = new Map<string, Dnd5eMessage>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  listen('dnd5e.postUseActivity', (activity, _usage, { message, templates }) => {
    const { target } = activity as Dnd5eActivity;
    const isPlaced = (templates ?? []).some(Boolean);
    if (!target.prompt || !target.template.type || isPlaced || !(message instanceof ChatMessage)) return;
    message.setFlag(MODULE_ID, 'areaSkipped', true).catch((error: unknown) => {
      log.warn('Could not note that no area was placed.', error);
    });
  });

  const tell = (event: 'area.skipped' | 'targets.chosen', message: Dnd5eMessage, targets: string[]): void => {
    const subject = message.getAssociatedActor()?.uuid;
    if (!subject) return;
    const { uuid: ref } = message;
    announce({ event, subject, targets, card: cardOf(message), certainty: 'recorded', ref, data: {} });
  };
  listen('updateChatMessage', (document, changed) => {
    const flags = changed.flags as Dnd5eMessage['flags'];
    if (flags?.[MODULE_ID]?.areaSkipped) tell('area.skipped', document as unknown as Dnd5eMessage, []);
  });
  listen('createChatMessage', (document, _options, userId) => {
    const message = document as unknown as Dnd5eMessage;
    if (message.type === 'usage') cards.set(userId, message);
  });
  listen('targetToken', user => {
    const { id } = user;
    if (!id) return;
    clearTimeout(timers.get(id));
    timers.set(
      id,
      setTimeout(() => {
        const message = cards.get(id);
        const targets = [...user.targets].flatMap(({ actor }) => actor?.uuid ?? []);
        if (message && targets.length > 0) tell('targets.chosen', message, [...new Set(targets)]);
      }, SETTLE),
    );
  });
}

/** What dnd5e shows: activities, rolls and areas in documents, and damage in a hook that follows from one. */
export const dnd5eEvents: PlaySource<DomainEvent> = {
  id: 'dnd5e',
  start: (announce, listen) => {
    listen('createChatMessage', document => {
      const message = document as unknown as Dnd5eMessage;
      const event = SHOWN_BY[message.type];
      const subject = event && message.getAssociatedActor()?.uuid;
      if (!event || !subject) return;
      announce({
        event,
        subject,
        targets: (message.system.targets ?? []).map(({ actor }) => actor),
        card: cardOf(message),
        ...(isHidden(message) && { hidden: true }),
        certainty: 'recorded',
        ref: message.uuid,
        data: { ...activityData(message), ...rollData(message) },
      });
    });
    watchCasting(announce, listen);
    const changed = (
      event: 'damage.taken' | 'healing.received',
      ref: string,
      uuid: string | null,
      total: number,
    ): void => {
      if (!uuid) return;
      announce({ event, subject: uuid, targets: [], certainty: 'recorded', ref, data: { amount: Math.abs(total) } });
    };
    listen('dnd5e.damageActor', (actor, { total }) => {
      changed('damage.taken', 'dnd5e.damageActor', actor.uuid, total);
    });
    listen('dnd5e.healActor', (actor, { total }) => {
      changed('healing.received', 'dnd5e.healActor', actor.uuid, total);
    });
    watchAppliedDamage(announce, listen);
    watchConcentration(announce, listen);
    watchTargeting(announce, listen);
    watchDisengage(announce, listen);
    watchReach(announce, listen);
    listen('createRegion', region => {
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
