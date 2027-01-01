import type { RecordedUse } from '@module/live/record';
import type { Wait } from '@module/model/definition';
import type { Dnd5eActor, Dnd5eMessage } from './types';

/** What a chat card shows of a use. */
export type CardReading = Omit<RecordedUse, 'source' | 'combatant' | 'turn'>;

/** What reading a card needs besides the card. */
export interface CardContext {
  /** What was rolled from the card since the message was made, oldest first. */
  follows: readonly Dnd5eMessage[];
  /** The actor whose card it is. */
  actor: Dnd5eActor;
  /** Finds an actor by UUID. */
  findActor: (uuid: string) => Dnd5eActor | undefined;
}

/**
 * Adds what an optional module knows to the reading of a card. The reading is complete without it: a refiner corrects
 * and adds, for modules that change how dnd5e's cards work.
 */
export interface CardRefiner {
  /** The ID of the module. */
  id: string;
  refine: (reading: CardReading, message: Dnd5eMessage, context: CardContext) => CardReading;
}

/**
 * Tell whether a message is not for everybody to see.
 * @param message - The message
 * @returns Whether it is limited to some users
 */
export const isHidden = (message: Dnd5eMessage): boolean => message.whisper.length > 0 || message.blind;

/**
 * Find the card that a message belongs to.
 * @param message - The message
 * @returns The ID of the card it was rolled from. For the card of an activity its own, also if another card led to it
 */
export const cardOf = (message: Dnd5eMessage): string =>
  message.type === 'usage' ? message.id : (message.system.origin?.id ?? message.id);

/** Activities whose effects are applied to targets whatever is rolled. */
const UNCONDITIONAL = new Set(['damage', 'heal', 'utility']);

/**
 * Work out whether a card's effects still have to be applied by somebody.
 * @param message - The card
 * @param context - What reading it needs
 * @returns Whether they do
 */
export function awaitsApplication(message: Dnd5eMessage, context: CardContext): boolean {
  const { targets = [], effects = [], item, concentration } = message.system;
  if (effects.length === 0) return false;
  // Once the concentration that would sustain them is over, there is nothing left to apply.
  if (concentration && ![...context.actor.effects].some(({ id }) => id === concentration)) return false;

  const uuids = effects.map(effect => (effect.startsWith('.') ? `${item?.uuid ?? ''}${effect}` : effect));
  const reached = [context.actor, ...targets.flatMap(target => context.findActor(target.actor) ?? [])];
  return !reached.some(actor =>
    [...actor.effects].some(
      effect =>
        effect.system.origin?.message === message.uuid ||
        uuids.includes(effect.origin ?? '') ||
        uuids.includes(effect._stats.duplicateSource ?? ''),
    ),
  );
}

/**
 * Work out whether an attack hit.
 * @param message - The message with the roll
 * @returns Whether it did, or `undefined` if that cannot be told, such as without a target
 */
export function didHit(message: Dnd5eMessage): boolean | undefined {
  const { targets = [] } = message.system;
  const [roll] = message.rolls;
  const [target] = targets;
  if (targets.length !== 1 || typeof target?.ac !== 'number' || roll?.total === undefined) return undefined;
  return roll.isCritical === true || (roll.isFumble !== true && roll.total >= target.ac);
}

/**
 * Work out what has to happen for an activity to go on, as far as dnd5e's messages show. They do not show whether damage
 * was applied, so an activity counts as over once its damage is rolled.
 * @param message - The card, or the attack roll where that is what counts
 * @param context - What reading it needs
 * @returns Who has to do what, or `undefined` if the activity is over
 */
function findWait(message: Dnd5eMessage, context: CardContext): Wait | undefined {
  const { type, system } = message;
  const { targets = [] } = system;
  const kind = system.activity?.type ?? '';
  const rolls = (wanted: string[]): Dnd5eMessage[] => context.follows.filter(follow => wanted.includes(follow.type));

  if (kind === 'attack') {
    const attack = type === 'attack' ? message : rolls(['attack']).at(-1);
    if (!attack) return { role: 'source', for: 'roll' };
    if (didHit(attack) === false) return undefined;
  } else if (kind === 'save' && rolls(['save']).length < Math.max(1, targets.length)) {
    return { role: 'target', for: 'roll' };
  }
  const rollsDamage = (message.getAssociatedActivity()?.labels.damages?.length ?? 0) > 0;
  if (rollsDamage && rolls(['damage', 'healing']).length === 0) return { role: 'source', for: 'damage' };
  if (type !== 'usage' || !UNCONDITIONAL.has(kind) || !awaitsApplication(message, context)) return undefined;
  return { role: 'target', for: 'application' };
}

/**
 * Read a chat message as dnd5e alone writes it.
 * @param message - The message
 * @param context - What reading it needs
 * @returns The use, or `undefined` if the message shows none, or none that another does not show too
 */
export function readCard(message: Dnd5eMessage, context: CardContext): CardReading | undefined {
  const { type, system, rolls } = message;
  const { activity, item, targets = [] } = system;
  if (!activity || !item || (type !== 'usage' && type !== 'attack')) return undefined;

  const weaponAttack = item.type === 'weapon' && activity.type === 'attack';
  // A weapon's card can be rolled from several times, so each roll counts and the card does not. Anything else costs the
  // same however often it is rolled.
  if (type === 'attack' && !weaponAttack && system.origin) return undefined;
  if (type === 'usage' && weaponAttack && context.follows.some(follow => follow.type === 'attack')) return undefined;

  const source = message.getAssociatedItem();
  const used = message.getAssociatedActivity();
  const waitsFor = findWait(message, context);
  const isPrivate = isHidden(message);

  const reading: CardReading = {
    id: message.id,
    card: cardOf(message),
    ...(!isPrivate && { name: item.name, activity: { item: item.uuid, id: activity.id } }),
    targets: isPrivate ? [] : targets.map(({ token }) => token),
    kind: weaponAttack ? (type === 'attack' ? 'attack' : 'begun') : 'use',
    activation: system.activation?.type ?? used?.activation?.type ?? null,
    identifier: source?.system.identifier ?? '',
    spellSlot: system.deltas?.actor?.some(({ keyPath }) => keyPath.startsWith('system.spells.')) ?? false,
    ...(waitsFor && { waitsFor }),
  };
  if (!weaponAttack) return reading;

  const [roll] = rolls;
  const [target] = targets;
  const critical = roll?.isCritical === true;
  const hit = didHit(message);
  // Whoever is at 0 Hit Points now was brought there by this attack or a later one: close enough to offer what it allows.
  const hitPoints = target && context.findActor(target.actor)?.system.attributes?.hp?.value;
  const range = used?.attack?.type.value || source?.system.attackType;

  const data: Record<string, unknown> = {
    weapon: item.id,
    baseItem: source?.system.type?.baseItem,
    // The record is sent as JSON, which has no sets.
    properties: item.properties && [...item.properties],
    mastery: system.mastery ?? roll?.options?.mastery ?? null,
    melee: range ? range === 'melee' && system.mode?.startsWith('thrown') !== true : undefined,
    target: isPrivate ? undefined : target?.token,
    hit,
    critical,
    killed: typeof hitPoints === 'number' ? hit !== false && hitPoints === 0 : undefined,
    activation: reading.activation,
  };
  return { ...reading, attack: { data } };
}
