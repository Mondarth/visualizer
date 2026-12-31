import type { Observation } from '@module/model/runtime';

/** One part of a damage roll. */
export interface DamagePart {
  amount: number;
  /** Such as `fire`. Missing, if the roll does not say. */
  type?: string;
  /** What the damage has beside its type, such as `mgc` for magical. */
  properties: string[];
  /** Whether it depends on a condition or save of its own, as an extra effect of a weapon can. */
  apart?: true;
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
}

export interface TargetEvidence {
  /** As they were before any of the damage was applied. */
  defences?: Defences;
  save?: { total?: number; dc?: number; success?: boolean };
  /** The damage that was applied, and not what the target had left to lose. Less than 0, if Hit Points were given back. */
  applied?: number;
}

/** What was seen of one attack, or of another use that does damage. */
export interface Evidence {
  /** The ID of the chat card. An attack can be made several times from one. */
  card: string;
  attack?: { total?: number; critical?: boolean; hit?: boolean };
  /** By the UUID of the message with the roll. */
  damage: Record<string, DamagePart[]>;
  /** By the UUID of the actor. */
  targets: Record<string, TargetEvidence>;
}

/** Older ones are dropped. */
const KEPT = 50;

const EVENTS = ['roll.attack', 'roll.save', 'roll.damage', 'damage.applied'] as const;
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
 * Take in what an event shows of damage: how it came about, or that it was applied.
 * @param all - What was gathered so far, oldest first
 * @param observation - The event
 * @param defencesOf - Reads what an actor has against damage at the moment
 * @returns What is gathered now. The same array, if the event shows nothing of it
 */
export function gather(
  all: readonly Evidence[],
  observation: Observation,
  defencesOf: (actor: string) => Defences | undefined,
): readonly Evidence[] {
  const { card, subject, targets, data, provenance } = observation;
  const event = EVENTS.find(shown => shown === observation.event);
  // Concentration has saves of its own, which say nothing of the damage.
  if (!event || card === undefined || (event === 'roll.save' && (data['kind'] ?? 'ability') !== 'ability')) return all;

  const message = (data['message'] as string | undefined) ?? provenance.ref;
  const index = indexOf(all, card, event, message);
  const before = all[index] ?? { card, damage: {}, targets: {} };
  const now: Evidence = { ...before, targets: { ...before.targets } };

  if (event === 'damage.applied') {
    const known = before.targets[subject];
    now.targets[subject] = { ...known, applied: (known?.applied ?? 0) + (data['amount'] as number) };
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
    if (event === 'roll.damage') now.damage = { ...before.damage, [message]: data['parts'] as DamagePart[] };
  }
  return index === -1 ? [...all, now].slice(-KEPT) : all.with(index, now);
}
