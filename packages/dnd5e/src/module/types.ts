/**
 * The parts of dnd5e's documents that this module reads. dnd5e publishes no types, so these describe what its 6.1 source
 * provides on prepared documents. Everything read from dnd5e goes through here.
 */

export interface Dnd5eEffect {
  uuid: string;
  name: string;
  statuses: ReadonlySet<string>;
  duration: { value: number | null };
  system: { changes?: { key: string; type: string; value: unknown }[] };
  type?: string;
  /** Whether whoever has the item has the effect too, so that nobody applies it. */
  transfer?: boolean;
  /** DAE's are for effects that go to whoever uses the activity. */
  flags?: { dae?: { selfTarget?: boolean; selfTargetAlways?: boolean } };
}

export interface Dnd5eActivity {
  id: string;
  uuid: string;
  type: string;
  name: string;
  img?: string | null;
  /** `spellSlot`: whether it takes one, where a spell of its kind does. */
  consumption: { targets: { type: string; target: string; value: string }[]; spellSlot?: boolean };
  requiresSpellSlot: boolean;
  requiresConcentration: boolean;
  /** The type of the area is empty or missing, if there is none. */
  target: { prompt: boolean; template: { type?: string } };
  /** `getEffect` looks up effects kept in a compendium, so may have to wait for them. `onSave` is on `save` activities. */
  effects: {
    getEffect: () => Dnd5eEffect | null | undefined | Promise<Dnd5eEffect | null | undefined>;
    onSave?: boolean;
    /** The levels that it is for. */
    level?: { min?: number | null; max?: number | null };
  }[];
  labels: { damages?: { formula?: string; damageType: string | null }[] };
  /** What it belongs to. */
  item?: Dnd5eItem;
  /** Whether it belongs to a spell. */
  isSpell?: boolean;
  /** `value` is how many of a unit of time it takes. */
  activation?: { type: string | null; value?: number | null };
  /** On `attack` activities. */
  attack?: { type: { value: string } };
  /** On `save` activities. */
  save?: { ability: ReadonlySet<string>; dc: { value: number | null } };
  /** `onSave` is on `save` activities. */
  damage?: { onSave?: string };
}

export interface Dnd5eItem {
  uuid: string;
  type?: string;
  name: string;
  img?: string;
  /** Whoever has it. Nobody, in a compendium or the sidebar. */
  actor?: { items: Iterable<Dnd5eActorItem> } | null;
  /** `cachedFor` is on a spell that another item's activity casts. */
  flags?: { dnd5e?: { cachedFor?: string } };
  system: {
    properties?: ReadonlySet<string>;
    /** On spells: how it is cast, such as `spell` or `ritual`. */
    method?: string;
    activities?: Iterable<Dnd5eActivity> & { size: number };
    source?: { rules?: string };
    identifier?: string;
    description?: { value?: string };
    /** On weapons. */
    attackType?: string | null;
    mastery?: string;
    type?: { baseItem?: string };
  };
}

/**
 * Tell whether an item is a Multiattack. What it allows is in its description alone.
 * @param item - The item
 * @param item.system - Its data
 * @param item.system.identifier - What dnd5e calls it, whatever its name
 * @returns Whether it is
 */
export const isMultiattackItem = ({ system }: { system: { identifier?: string } }): boolean =>
  system.identifier === 'multiattack';

/**
 * View a document as a dnd5e item.
 * @param document - Any document
 * @returns The same document, or `undefined` if it is not an item with activities or a Multiattack, which needs none
 */
export function asDnd5eItem(document: unknown): Dnd5eItem | undefined {
  if (!(document instanceof Item)) return undefined;
  const candidate = document as unknown as Dnd5eItem;
  return (candidate.system.activities?.size ?? 0) > 0 || isMultiattackItem(candidate) ? candidate : undefined;
}

/** The message types that show something being used are `usage`, for its card, and `attack`, for a roll. */
export interface Dnd5eMessage {
  id: string;
  uuid: string;
  type: string;
  /** The users it is limited to. Everybody, if empty. */
  whisper: string[];
  blind: boolean;
  flags?: { 'mondarth-visualizer-dnd5e'?: { areaSkipped?: boolean } };
  speaker: { actor?: string | null; token?: string | null };
  rolls: {
    formula?: string;
    total?: number;
    isCritical?: boolean;
    isFumble?: boolean;
    isSuccess?: boolean;
    /** `target` is the AC or DC to reach. */
    /** `type` and `properties` are on damage, whose type is not always known. `midi-qol` is there if midi-qol made the roll. */
    options?: {
      mastery?: string;
      target?: number;
      type?: string;
      properties?: Iterable<string>;
      'midi-qol'?: { rollType?: string };
    };
  }[];
  system: {
    activity?: { id: string; type: string };
    item?: { id: string; name: string; type: string; uuid: string; properties?: Set<string> };
    activation?: { type: string | null };
    /** On rolls. */
    ability?: string;
    /** On saves: `ability`, `concentration` or `death`. */
    type?: string;
    /** On damage: what of the target's traits the attacker ignores or weakens. */
    applicationOptions?: { downgrade?: Iterable<string>; ignore?: Partial<Record<string, Iterable<string>>> };
    /** The ID of the effect that shows the Concentration it began. */
    concentration?: string | null;
    /** On `prompt`: what is asked for. */
    buttons?: { type: string; dc?: number | null }[];
    /** What using it cost. That of items is by their ID. */
    deltas?: { actor?: { keyPath: string }[]; item?: Record<string, unknown> } | null;
    effects?: string[];
    mastery?: string | null;
    mode?: string | null;
    /** The card an attack was rolled from. */
    origin?: { id: string } | null;
    targets?: { actor: string; ac: number | null; name: string; token: string }[];
  };
  getAssociatedActor: () => { uuid: string } | null | undefined;
  getAssociatedActivity: () => Dnd5eActivity | undefined;
  getAssociatedItem: () => Dnd5eItem | undefined;
}

export interface Dnd5eDamageTrait {
  value?: Iterable<string>;
  /** Properties of physical damage that it does not count for. */
  bypasses?: Iterable<string>;
  /** What else somebody wrote about it. */
  custom?: string;
}

/** What is read of an actor's items. */
export interface Dnd5eActorItem {
  id?: string;
  name?: string;
  flags?: { dnd5e?: { cachedFor?: string } };
  type?: string;
  system: {
    identifier?: string;
    description?: { value?: string };
    activities?: Iterable<{ activation?: { type: string | null } }>;
    /** On weapons, as are those that follow. */
    attackType?: string | null;
    equipped?: boolean;
    range?: { reach?: number | null; units?: string | null };
    /** The masteries the actor can use with it. Nothing, if it has not mastered it. */
    masteryOptions?: readonly { value: string }[] | null;
    properties?: ReadonlySet<string>;
    quantity?: number;
    /** On spells, as are those that follow. 0 for a cantrip. */
    level?: number;
    /** How it is cast, such as `spell` or `pact` for the ways that spend slots. */
    method?: string;
    /** 0 while it is not prepared. */
    prepared?: number;
  };
}

export interface Dnd5eActor {
  uuid: string;
  items: Iterable<Dnd5eActorItem>;
  statuses?: ReadonlySet<string>;
  getRollData?: () => Record<string, unknown>;
  effects: Iterable<{
    id: string;
    uuid: string;
    name?: string;
    active?: boolean;
    statuses?: ReadonlySet<string>;
    origin: string | null;
    system: { origin?: { message?: string | null; effect?: string | null } | null };
    _stats: { duplicateSource?: string | null };
  }>;
  system: {
    attributes?: {
      hp?: {
        value?: number | null;
        max?: number | null;
        effectiveMax?: number | null;
        temp?: number | null;
        dt?: number | null;
      };
      ac?: { value?: number | null };
    };
    /** Immunity, resistance and vulnerability to damage, and what is added to it, as formulas by type. */
    traits?: {
      di?: Dnd5eDamageTrait;
      dr?: Dnd5eDamageTrait;
      dv?: Dnd5eDamageTrait;
      /** midi-qol adds its own. */
      dm?: { amount?: Record<string, string>; bypasses?: Iterable<string>; midi?: object };
    };
    /** On NPCs. */
    resources?: { legres?: { max?: number | null } };
    abilities?: Partial<Record<string, { save?: { value?: number } }>>;
    /** Slots by kind. An actor without any has them too, with a `max` of 0. */
    spells?: Record<string, { level?: number; value?: number; max?: number }>;
  };
}

/**
 * Find what an actor has that may matter to its turn.
 * @param actor - Any actor
 * @returns The dnd5e identifiers of its features and other items
 */
export function featuresOf(actor: Actor.Implementation | NonNullable<Dnd5eItem['actor']>): Set<string> {
  const { items } = actor as unknown as Dnd5eActor;
  return new Set([...items].flatMap(({ system }) => system.identifier || []));
}

/**
 * Find the edition of the game that an item is from.
 * @param item - The item
 * @param item.system - Its data
 * @returns The ID of its vocabulary
 */
export const editionOf = ({ system }: Partial<Dnd5eItem>): '2014' | '2024' =>
  system?.source?.rules === '2014' ? '2014' : '2024';
