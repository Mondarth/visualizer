import type { Listen } from '@module/api/listeners';
import type { Announce } from '@module/events/catalogue';
import type { DomainEvent } from '@module/model/definitions/vocabulary-5e';
import { MODULE_ID } from '@module/lib/constants';
import { LANG, localize } from '@module/lib/localize';
import { log } from '@module/lib/logger';
import type { Castings } from '@module/live/ports';
import { longActionsOf } from './long-action';
import { ritualCasting } from './ritual';
import type { Dnd5eActivity, Dnd5eItem } from './types';

/*
 * Makes an action of several turns wait for the last of them. dnd5e spends everything and applies all effects at once, so it is
 * stopped after its user has chosen how to use it and before anything is spent, and used again once all turns are taken. In
 * between, an effect on the actor keeps what was chosen, so it reaches every client and outlasts a reload.
 */

/** What an actor's effect says of what it is taking several turns for. */
export interface Casting {
  /** The UUID of the item, and the ID of its activity. */
  item: string;
  activity: string;
  ritual: boolean;
  /** What it takes one of on each turn. */
  cost: string;
  /** The ID of the user who began it, and who uses it in the end. */
  user: string;
  /** What that user chose, for dnd5e. */
  usage: Pick<Usage, 'consume' | 'spell' | 'cause'>;
  /** Whether all turns are taken. */
  complete: boolean;
}

/** What is read of dnd5e's configuration of a use. */
interface Usage {
  consume?: boolean | { spellSlot?: boolean; resources?: unknown };
  spell?: { slot?: string };
  /** The activity that this one is used through, by its UUID relative to the actor, and what to spend of it. */
  cause?: { activity?: string; resources?: unknown };
}

/** What is used of an actor. */
interface Caster {
  uuid: string;
  effects: Iterable<CastingEffect>;
  concentration?: { effects: ReadonlySet<CastingEffect> };
  system: { attributes?: { concentration?: { limit?: number } } };
}

interface CastingEffect {
  id: string;
  uuid: string;
  parent: Caster | null;
  flags?: { [MODULE_ID]?: { casting?: Casting } };
  update: (changes: object) => Promise<unknown>;
  delete: () => Promise<unknown>;
}

type UsableActivity = Dnd5eActivity & {
  actor: Caster | null;
  item: Dnd5eItem;
  use: (usage: object, dialog: object, message: object) => Promise<unknown>;
};

/** How long others, such as midi-qol, have to end Concentration by themselves, in milliseconds. */
const OTHERS_FIRST = 1000;

/** Register whether it does. To be called once, during `init`. */
export function registerHoldCasting(): void {
  game.settings.register(MODULE_ID, 'holdCasting', {
    name: `${LANG}.Setting.holdCasting.Name`,
    hint: `${LANG}.Setting.holdCasting.Hint`,
    scope: 'world',
    config: true,
    type: Boolean,
    default: false,
  });
}

/**
 * Read whether actions of several turns are made to wait.
 * @returns Whether they are
 */
export const holdsCasting = (): boolean => game.settings.get(MODULE_ID, 'holdCasting');

const attempt = (work: Promise<unknown>): void => {
  work.catch((error: unknown) => {
    log.error('An action of several turns could not go on.', error);
  });
};

const castingOf = ({ flags }: CastingEffect): Casting | undefined => flags?.[MODULE_ID]?.casting;

/**
 * Find what an actor is taking several turns for.
 * @param actor - The actor
 * @returns The effects that say so
 */
const castingsOf = (actor: Caster): { effect: CastingEffect; casting: Casting }[] =>
  [...actor.effects].flatMap(effect => {
    const casting = castingOf(effect);
    return casting ? [{ effect, casting }] : [];
  });

/**
 * Tell whether a use is one of a spell as a ritual, before it costs anything.
 * @param activity - The activity
 * @param usage - What its user chose
 * @param usage.consume - What to spend
 * @returns Whether it is
 */
function choseRitual(activity: Dnd5eActivity, { consume }: Usage): boolean {
  const casting = ritualCasting(activity);
  if (casting !== 'offered') return casting === 'only';
  if (typeof consume === 'boolean') return !consume;
  const { spellSlot = false, resources = [] } = consume ?? {};
  return !spellSlot && Array.isArray(resources) && resources.length === 0;
}

/**
 * Begin something that takes several turns.
 * @param activity - The activity
 * @param actor - Whoever does it
 * @param usage - What its user chose
 * @param usage.consume - What to spend
 * @param usage.spell - The slot to spend
 * @param usage.cause - What it is used through
 * @param way - How it is used
 * @param way.ritual - Whether that is as a ritual
 * @param way.cost - What it takes one of on each turn
 */
async function begin(
  activity: UsableActivity,
  actor: Caster,
  { consume, spell, cause }: Usage,
  { ritual, cost }: Pick<Casting, 'ritual' | 'cost'>,
): Promise<void> {
  const { item } = activity;
  // Nobody does two such things at once.
  for (const { effect } of castingsOf(actor)) await effect.delete();
  const concentrates = activity.isSpell === true;
  const held = [...(actor.concentration?.effects ?? [])];
  const limit = actor.system.attributes?.concentration?.limit ?? 1;
  if (concentrates) for (const effect of held.slice(0, Math.max(0, held.length + 1 - limit))) await effect.delete();
  const casting: Casting = {
    item: item.uuid,
    activity: activity.id,
    ritual,
    cost,
    user: game.user?.id ?? '',
    usage: { ...(consume !== undefined && { consume }), ...(spell && { spell }), ...(cause && { cause }) },
    complete: false,
  };
  const data = {
    name: localize(`${LANG}.LongAction.Effect`, { name: item.name }),
    ...(item.img && { img: item.img }),
    origin: item.uuid,
    // It has no duration, so Foundry and dnd5e would take it for one that is always there, and not show it on the token.
    showIcon: CONST.ACTIVE_EFFECT_SHOW_ICON.ALWAYS,
    // dnd5e takes whoever has this condition for concentrating, and asks for the saves.
    ...(concentrates && { statuses: ['concentrating'], system: { type: 'concentrating' } }),
    flags: {
      [MODULE_ID]: { casting },
      dnd5e: {
        isTemporary: true,
        activity: { type: activity.type, id: activity.id, uuid: activity.uuid },
        item: { type: item.type, id: item.uuid.split('.').at(-1), uuid: item.uuid },
      },
    },
  };
  await ActiveEffect.implementation.create(data as never, { parent: actor as never });
}

/**
 * Ask whether to stop something that takes several turns. Its chart then ends with the effect.
 * @param effect - The effect that says it is under way
 * @param name - The name of what is used
 */
async function offerToStop(effect: CastingEffect, name: string): Promise<void> {
  const isStopped = await foundry.applications.api.DialogV2.confirm({
    window: { title: localize(`${LANG}.LongAction.Effect`, { name }) },
    content: `<p>${localize(`${LANG}.LongAction.Stop`)}</p>`,
    rejectClose: false,
  });
  if (isStopped === true && effect.parent) await remove(effect.parent.uuid, effect);
}

/**
 * Decide whether something may be used now.
 * @param activity - The activity
 * @param usage - What its user chose
 * @returns `false`, if it has to wait for the last of its turns
 */
function decide(activity: UsableActivity, usage: Usage): boolean {
  const { actor } = activity;
  const { combat } = game;
  if (!actor || !activity.item.uuid) return true;
  const own = castingsOf(actor).find(
    ({ casting }) => casting.item === activity.item.uuid && casting.activity === activity.id,
  );
  if (own?.casting.complete) return true;
  // What another activity brings about is part of that. A spell that an item or feature casts takes its own time, though.
  const { cause } = usage;
  const isPart = cause !== undefined && cause.activity !== activity.item.flags?.dnd5e?.cachedFor;
  // Somebody has to count the turns, and there have to be some.
  const isOwnTurn = combat?.started === true && combat.combatant?.actor?.uuid === actor.uuid;
  if (!holdsCasting() || !game.users?.activeGM || !isOwnTurn || isPart) return true;
  const ritual = choseRitual(activity, usage);
  const long = longActionsOf(activity)[ritual ? 'ritual' : 'usual'];
  if (!long) return true;
  if (own) {
    attempt(offerToStop(own.effect, activity.item.name));
    return false;
  }
  attempt(begin(activity, actor, usage, { ritual, cost: long.budget }));
  const name = { name: activity.item.name, turns: `${long.turns}` };
  ui.notifications?.info(localize(`${LANG}.LongAction.Begun`, name));
  return false;
}

/**
 * Use something, now that all turns are taken for it.
 * @param casting - What it is
 * @param casting.item - The UUID of its item
 * @param casting.activity - The ID of its activity
 * @param casting.usage - What its user chose
 */
async function finish({ item, activity: id, usage }: Casting): Promise<void> {
  const system = (fromUuidSync(item) as unknown as Dnd5eItem | null)?.system;
  const activity = [...(system?.activities ?? [])].find(known => known.id === id) as UsableActivity | undefined;
  await activity?.use(foundry.utils.deepClone(usage), { configure: false }, {});
}

/**
 * Start making actions of several turns wait, for as long as the GM's setting says so.
 * @param listen - Listens to Foundry's hooks
 */
export function startHoldingCasting(listen: Listen): void {
  listen('dnd5e.preActivityConsumption', (activity, usage) => decide(activity as UsableActivity, usage));
  listen('updateActiveEffect', (document, changed) => {
    const flags = changed.flags as { [MODULE_ID]?: { casting?: Partial<Casting> } } | undefined;
    if (flags?.[MODULE_ID]?.casting?.complete !== true) return;
    const casting = castingOf(document as unknown as CastingEffect);
    if (!casting) return;
    // Its user chooses the targets. Without that user, a GM does.
    const { user, users } = game;
    const isAway = ![...(users ?? [])].some(({ id, active }) => id === casting.user && active);
    if (user?.id === casting.user || (isAway && user?.isActiveGM)) attempt(finish(casting));
  });
  listen('dnd5e.postUseActivity', used => {
    const { actor, id, item } = used as UsableActivity;
    if (!actor) return;
    for (const { effect, casting } of castingsOf(actor)) {
      if (casting.complete && casting.item === item.uuid && casting.activity === id)
        attempt(remove(actor.uuid, effect));
    }
  });
}

/**
 * Announce that somebody begins something that takes several turns.
 * @param announce - Passes on what happened
 * @param listen - Listens to Foundry's hooks
 */
export function watchCasting(announce: Announce<DomainEvent>, listen: Listen): void {
  listen('createActiveEffect', document => {
    const effect = document as unknown as CastingEffect;
    const { id, uuid, parent } = effect;
    const casting = castingOf(effect);
    if (!casting || !parent) return;
    const { item, activity, ritual, cost } = casting;
    const data = { item, activity, ritual, cost };
    announce({
      event: 'action.begun',
      subject: parent.uuid,
      targets: [],
      card: id,
      certainty: 'recorded',
      ref: uuid,
      data,
    });
  });
}

/**
 * Find the effect of something that takes several turns.
 * @param actor - The UUID of whoever does it
 * @param id - The ID of the effect
 * @returns The effect, if it is still there
 */
const effectOf = (actor: string, id: string): CastingEffect | undefined =>
  [...((fromUuidSync(actor) as unknown as Caster | null)?.effects ?? [])].find(effect => effect.id === id);

/**
 * Remove the effect of something that takes several turns. Whoever ends Concentration, such as midi-qol, can be quicker.
 * @param actor - The UUID of whoever does it
 * @param effect - The effect
 */
async function remove(actor: string, effect: CastingEffect): Promise<void> {
  try {
    await effect.delete();
  } catch (error) {
    if (effectOf(actor, effect.id)) throw error;
  }
}

/** Carries out what the charts of such actions come to, on the client that runs them. */
export const castings: Castings = {
  complete: (actor, id) => {
    const effect = effectOf(actor, id);
    if (effect) attempt(effect.update({ [`flags.${MODULE_ID}.casting.complete`]: true }));
  },
  end: (actor, id) => {
    // Foundry reports an error to whoever deletes what another client has just deleted, so others go first.
    setTimeout(() => {
      const effect = effectOf(actor, id);
      if (effect) attempt(remove(actor, effect));
    }, OTHERS_FIRST);
  },
};
