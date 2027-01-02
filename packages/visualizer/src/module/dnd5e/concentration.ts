import type { Listen } from '@module/api/listeners';
import type { Care, Remnant } from '@module/dnd5e/compare/concentration';
import type { Announce } from '@module/events/catalogue';
import type { DomainEvent } from '@module/model/definitions/vocabulary-5e';
import type { Dnd5eActor, Dnd5eMessage } from './types';

type HitPoints = Partial<Record<'value' | 'temp' | 'effectiveMax', number | null>>;

/** What dnd5e, and midi-qol with it, adds to a change of an actor. */
interface UpdateOptions {
  dnd5e?: {
    /** The Hit Points before. */
    hp?: HitPoints;
    /** `false`, if no save for Concentration is to be asked for. */
    concentrationCheck?: boolean;
  };
  isRest?: boolean;
  isAdvancement?: boolean;
}

/** The status of whoever concentrates. */
const CONCENTRATING = 'concentrating';

/**
 * Announce damage to whoever concentrates, and the saves asked for because of it. Everything about the damage is in one update,
 * which reaches every client.
 * @param announce - Passes on what happened
 * @param listen - Listens to Foundry's hooks
 */
export function watchConcentration(announce: Announce<DomainEvent>, listen: Listen): void {
  listen('updateActor', (document, changed, options) => {
    const { hp } = (changed.system as { attributes?: { hp?: HitPoints } } | undefined)?.attributes ?? {};
    const { dnd5e, isRest, isAdvancement } = options as UpdateOptions;
    const before = dnd5e?.hp;
    if (!hp || !before || isRest || isAdvancement) return;
    const actor = document as unknown as Dnd5eActor;
    const effects = [...actor.effects].filter(({ statuses, active }) => active && statuses?.has(CONCENTRATING));
    const now: HitPoints = actor.system.attributes?.hp ?? {};
    const temp = (before.temp ?? 0) - (now.temp ?? 0);
    const amount = (before.value ?? 0) - (now.value ?? 0) + temp;
    // dnd5e does not count what somebody had above their maximum.
    const isAbove = temp <= 0 && typeof now.effectiveMax === 'number' && (now.value ?? 0) >= now.effectiveMax;
    const [effect] = effects;
    if (!effect || amount <= 0 || isAbove) return;

    const card = game.messages?.contents.findLast(
      message => (message as unknown as Dnd5eMessage).system.concentration === effect.id,
    )?.id;
    const isLegacy =
      (game.settings.get as (scope: string, key: string) => unknown)('dnd5e', 'rulesVersion') === 'legacy';
    announce({
      event: 'concentration.damaged',
      subject: actor.uuid,
      targets: [],
      certainty: 'recorded',
      ref: 'updateActor',
      data: {
        effects: effects.map(({ uuid }) => uuid),
        ...(effect.origin && { item: effect.origin }),
        ...(card && { card }),
        damage: {
          amount,
          ...((now.value ?? 0) <= 0 && { dropped: true }),
          ...(dnd5e.concentrationCheck === false && { waived: true }),
          ...(isLegacy && { ruleset: '2014' }),
        },
      },
    });
  });
  listen('createChatMessage', document => {
    const message = document as unknown as Dnd5eMessage;
    const request = message.type === 'prompt' && message.system.buttons?.find(({ type }) => type === 'concentration');
    const subject = request && message.getAssociatedActor()?.uuid;
    if (subject) announceRequest(announce, message, subject, request.dc ?? undefined);
  });
}

/**
 * Announce that a save for Concentration is asked for.
 * @param announce - Passes on what happened
 * @param message - The message that asks for it
 * @param message.uuid - Its UUID
 * @param subject - The UUID of whoever is asked
 * @param dc - The DC, if it is known
 */
export function announceRequest(
  announce: Announce<DomainEvent>,
  { uuid }: Pick<Dnd5eMessage, 'uuid'>,
  subject: string,
  dc: number | undefined,
): void {
  const data = dc === undefined ? {} : { dc };
  announce({ event: 'save.requested', subject, targets: [], certainty: 'recorded', ref: uuid, data });
}

/**
 * Find the effects that were sustained by Concentration that is gone, on every actor in the world and on the tokens in view.
 * @param sources - The UUIDs of the effects that showed the Concentration
 * @returns The effects
 */
export function remnantsOf(sources: readonly string[]): Remnant[] {
  const tokens = [canvas.scene, game.combat?.scene].flatMap(scene => [...(scene?.tokens ?? [])]);
  const actors = new Set([
    ...(game.actors ?? []),
    ...tokens.map(({ actor }) => actor),
  ] as unknown as (Dnd5eActor | null)[]);
  return [...actors].flatMap(actor =>
    [...(actor?.effects ?? [])].flatMap(effect =>
      sources.includes(effect.origin ?? '') || sources.includes(effect.system.origin?.effect ?? '')
        ? [{ target: actor?.uuid ?? '', name: effect.name ?? '' }]
        : [],
    ),
  );
}

/**
 * Tell what dnd5e sees to by itself. It leaves it to the player to end Concentration.
 * @returns What it does
 */
export function dnd5eCare(): Care {
  const isOff =
    (game.settings.get as (scope: string, key: string) => unknown)('dnd5e', 'disableConcentration') === true;
  return { asks: !isOff, endsOnFailure: false, endsOnDrop: false, clears: true };
}
