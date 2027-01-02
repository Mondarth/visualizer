import type { Observation, Operand } from '@mondarth/visualizer-api';

/** One part of a damage roll. */
export interface DamagePart {
  amount: number;
  /** Such as `fire`. Missing, if the roll does not say. */
  type?: string;
  /** What the damage has beside its type, such as `mgc` for magical. */
  properties: string[];
  /** Whether it depends on a condition or save of its own, as an extra effect of a weapon can. */
  apart?: true;
  /** On healing: the most that the dice can give. */
  most?: number;
}

/** The types of damage that something is about, and the properties of physical damage that get around it. */
export interface DamageTrait {
  types: string[];
  bypasses: string[];
}

/** What a target has against damage. */
export interface Defences {
  ac?: number;
  /** Less damage than this does nothing. */
  threshold?: number;
  immunity: DamageTrait;
  resistance: DamageTrait;
  vulnerability: DamageTrait;
  /** What is added to damage of a type. `null`, if that is not known. */
  modifiers: Record<string, number | null>;
  modifierBypasses: string[];
  /** Whether it has something else against damage, which its data does not describe in a way that can be worked out. */
  special?: true;
  /** Whether it can turn a failed save into a success. */
  legendaryResistance?: true;
}

/** An effect that an activity gives its targets. */
export interface AppliedEffect {
  /** The UUID of the effect that is copied. */
  id: string;
  name: string;
  /** Whether a successful save does not prevent it. */
  onSave?: true;
}

/** What a change set makes of healing. */
export interface HouseHealing {
  /** The name of the set that it comes from. Text, or a localization key. */
  set: string;
  /** How much each part is instead. It can read `most`, the most that the dice of the part can give. */
  part: Operand;
  /** The ID of the budget that a use has to take one of. */
  cost: string;
  /** Whether this use does. */
  paid: boolean;
}

/** What an activity says of what it does to its targets. */
export interface Rule {
  /** What decides over it. */
  kind: 'attack' | 'save' | 'other';
  dc?: number;
  /** What a successful save leaves of it. */
  onSave: 'none' | 'half' | 'full';
  effects?: AppliedEffect[];
  /** What the change sets that were on make of its healing. */
  house?: HouseHealing;
}

/** Reads how things are at the moment, which can be different later. */
export interface Notes {
  defencesOf: (actor: string) => Defences | undefined;
  ruleOf: (activity: { item: string; id: string }) => Rule | undefined;
}

export interface TargetEvidence {
  /** As they were before any of the damage was applied. */
  defences?: Defences;
  save?: { total?: number; dc?: number; success?: boolean };
  /** The damage that was applied, and not what the target had left to lose. Less than 0, if Hit Points were given back. */
  applied?: number;
  /** Whether that left it with all of its Hit Points. */
  full?: true;
  /** The effects it was given, by the UUIDs of those that they are copies of. */
  effects?: string[];
}

/** What was seen of one attack, or of another use that does damage or has effects. */
export interface Evidence {
  /** Tells it from the others. Counts up. */
  id: number;
  /** The ID of the chat card. An attack can be made several times from one. */
  card: string;
  rule?: Rule;
  /** Whether the attacker changes what counts against the damage, such as by ignoring resistance. */
  special?: true;
  attack?: { total?: number; critical?: boolean; fumble?: boolean; hit?: boolean; mastery?: string };
  /** By the UUID of the message with the roll. */
  damage: Record<string, DamagePart[]>;
  /** By the UUID of the actor. */
  targets: Record<string, TargetEvidence>;
}

/** Older ones are dropped. */
const KEPT = 50;

const EVENTS = ['activity.use', 'roll.attack', 'roll.save', 'roll.damage', 'damage.applied', 'effect.applied'] as const;
type Shown = (typeof EVENTS)[number];

/**
 * Find what an event belongs to.
 * @param all - What was gathered, oldest first
 * @param card - The ID of the card
 * @param event - The event
 * @param message - The UUID of the message that it is about
 * @returns Where it is, or -1 if it is the first of its kind
 */
function indexOf(all: readonly Evidence[], card: string, event: Shown, message: string): number {
  const rolled = all.findLastIndex(evidence => evidence.card === card && message in evidence.damage);
  const latest = all.findLastIndex(evidence => evidence.card === card);
  if (event === 'damage.applied') return rolled === -1 ? latest : rolled;
  // Another attack from the same card, after the damage of the one before.
  const isNext = event === 'roll.attack' && Object.keys(all[latest]?.damage ?? {}).length > 0;
  return isNext ? -1 : latest;
}

/**
 * Find the card that an event belongs to. An effect comes with no card, but with where it was applied from, and where it was copied from.
 * @param all - What was gathered so far, oldest first
 * @param observation - The event
 * @returns The ID of the card, or `undefined` if that is not known
 */
export function cardFor(all: readonly Evidence[], observation: Observation): string | undefined {
  const { event, card, subject, data } = observation;
  if (event !== 'effect.applied') return card;
  const [, id] = /^ChatMessage\.(\w+)$/.exec((data['message'] as string | undefined) ?? '') ?? [];
  const sources = (data['sources'] ?? []) as string[];
  const given = all.findLast(
    ({ rule, targets }) => subject in targets && rule?.effects?.some(effect => sources.includes(effect.id)),
  );
  return id ?? given?.card;
}

/**
 * Take in what an event shows: how damage or an effect came about, or that it was applied.
 * @param all - What was gathered so far, oldest first
 * @param observation - The event
 * @param notes - Reads how things are at the moment
 * @param notes.defencesOf - Reads what an actor has against damage
 * @param notes.ruleOf - Reads what an activity says of its damage
 * @returns What is gathered now. The same array, if the event shows nothing of it
 */
export function gather(
  all: readonly Evidence[],
  observation: Observation,
  { defencesOf, ruleOf }: Notes,
): readonly Evidence[] {
  const { subject, targets, data, provenance } = observation;
  const card = cardFor(all, observation);
  const event = EVENTS.find(shown => shown === observation.event);
  // Concentration has saves of its own, which say nothing of the damage.
  if (!event || card === undefined || (event === 'roll.save' && (data['kind'] ?? 'ability') !== 'ability')) return all;

  const message = (data['message'] as string | undefined) ?? provenance.ref;
  const index = indexOf(all, card, event, message);
  const before = all[index] ?? { id: (all.at(-1)?.id ?? 0) + 1, card, damage: {}, targets: {} };
  const now: Evidence = { ...before, targets: { ...before.targets } };
  const { item, activity: id } = data;
  if (!now.rule && typeof item === 'string' && typeof id === 'string') {
    const rule = ruleOf({ item, id });
    if (rule) now.rule = rule;
  }
  // Without effects, there is nothing to compare before something is rolled.
  if (event === 'activity.use' && !now.rule?.effects) return all;

  if (event === 'effect.applied') {
    const known = before.targets[subject];
    const sources = data['sources'] as string[];
    const given = (now.rule?.effects ?? []).filter(effect => sources.includes(effect.id)).map(effect => effect.id);
    if (given.length === 0) return all;
    now.targets[subject] = { ...known, effects: [...new Set([...(known?.effects ?? []), ...given])] };
  } else if (event === 'damage.applied') {
    const known = before.targets[subject];
    const amount = data['amount'] as number;
    // Healing is often given to somebody who was not targeted, and does not change what they have against it.
    const defences = known?.defences ?? (amount < 0 ? defencesOf(subject) : undefined);
    now.targets[subject] = {
      ...known,
      ...(defences && { defences }),
      applied: (known?.applied ?? 0) + amount,
      ...(data['full'] === true && { full: true }),
    };
  } else {
    const aimedAt = event === 'roll.save' ? [subject] : [...targets, ...Object.keys(before.targets)];
    for (const target of new Set(aimedAt)) {
      const known = before.targets[target];
      const defences = known?.applied === undefined ? defencesOf(target) : undefined;
      if (!defences) now.targets[target] = { ...known };
      else {
        // An attack is held against the Armor Class at that time.
        const ac = event === 'roll.attack' ? defences.ac : (known?.defences?.ac ?? defences.ac);
        now.targets[target] = { ...known, defences: { ...defences, ...(ac !== undefined && { ac }) } };
      }
    }
    if (event === 'roll.attack') now.attack = data;
    if (event === 'roll.save') now.targets[subject] = { ...now.targets[subject], save: data };
    if (event === 'roll.damage') {
      now.damage = { ...before.damage, [message]: data['parts'] as DamagePart[] };
      if (data['special']) now.special = true;
    }
  }
  return index === -1 ? [...all, now].slice(-KEPT) : all.with(index, now);
}
