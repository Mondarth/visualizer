import type { Expression, Provenance } from './definition';

/** What an actor has a limited number of each round, and can pay for attacks with. */
export type Budget = 'action' | 'bonusAction' | 'reaction';

/** What an actor can cast spells with. */
export interface Casting {
  /** What the spells it can spend a slot on cost. */
  costs: ReadonlySet<Budget>;
  /** Whether it has any slot left. */
  slotsLeft: boolean;
}

/**
 * What an actor's equipment, spells and activities make possible, where that is not a feature:
 * - `cleave`, `nick`: it has mastered a weapon with that property
 * - `light-weapons`: it has two weapons with the Light property
 * - `bonus-action`: it has something that costs a Bonus Action
 * - `spell-slots`: it has spell slots, expended or not
 */
export type Capability = 'cleave' | 'nick' | 'light-weapons' | 'bonus-action' | 'spell-slots';

/** What decides which parts of the rules an actor has any use for. */
export interface Abilities {
  /** The identifiers of its features. */
  features: ReadonlySet<string>;
  /** What it can do besides. Nothing is ruled out, if left out. */
  capabilities?: ReadonlySet<Capability> | undefined;
}

/**
 * Permission to make attacks: where it comes from, what it costs, and what it allows. Taking the Attack action is one
 * grant among others, which is what keeps "took an action" and "made an attack" apart.
 */
export interface AttackGrant {
  id: string;
  label: string;
  /** The dnd5e identifier of the feature or feat that gives the grant. Everybody has it, if left out. */
  feature?: string;
  /** What the grant is of no use without. An attack made with it anyway still counts. */
  needs?: Capability;
  cost: Budget | 'none';
  /** How many attacks each payment allows. */
  attacks: number;
  /** Whether the attack counts as made with the Attack action, which other grants may depend on. */
  partOfAttackAction: boolean;
  /** How often the grant can be used, where its cost does not already limit it. */
  limit?: 'turn' | 'attackAction';
  /** An earlier attack in the same turn that the grant depends on. `when` reads that attack as its event. */
  unlockedBy?: { during: 'attackAction' | 'any'; when: Expression };
  /** Which attacks can be made with it. Reads the attack as its event, and the earlier one as `unlock`. */
  allows?: Expression;
  /** Whether the attack's damage includes the ability modifier. */
  abilityModifier: 'normal' | 'onlyIfNegative';
  provenance: Provenance;
}

/** A feature that alters grants instead of adding one. */
export interface GrantModifier {
  id: string;
  label: string;
  feature?: string;
  /** What it is of no use without. */
  needs?: Capability;
  /** The IDs of the grants altered. */
  modifies: string[];
  /** Present if it is used by choice, attack by attack, in place of the unaltered grant. In force always, if not. */
  choice?: { when: Expression; limit?: 'turn' };
  /** What changes. Of several numbers of attacks, the highest applies: they do not add up. */
  set: Partial<Pick<AttackGrant, 'cost' | 'attacks' | 'partOfAttackAction' | 'abilityModifier'>>;
  provenance: Provenance;
}

/** One way of using a grant: as it is, or altered by a modifier used by choice. */
export interface GrantOption {
  grant: AttackGrant;
  modifier?: GrantModifier;
}

/**
 * Work out whether an actor can use something.
 * @param thing - What it takes
 * @param abilities - What the actor has
 * @returns Whether it can
 */
export function canUse(thing: Pick<AttackGrant, 'feature' | 'needs'>, abilities: Abilities): boolean {
  const { feature, needs } = thing;
  const { features, capabilities } = abilities;
  if (feature !== undefined && !features.has(feature)) return false;
  return needs === undefined || capabilities === undefined || capabilities.has(needs);
}

/**
 * The grants an actor has, with what always applies to them already applied.
 * @param grants - Every grant there is
 * @param modifiers - Every modifier there is
 * @param features - The identifiers of the actor's features
 * @returns Each way the actor can use a grant
 */
export function grantOptions(
  grants: readonly AttackGrant[],
  modifiers: readonly GrantModifier[],
  features: ReadonlySet<string>,
): GrantOption[] {
  const has = ({ feature }: { feature?: string }): boolean => feature === undefined || features.has(feature);
  const held = modifiers.filter(has);

  return grants.filter(has).flatMap(original => {
    const applicable = held.filter(({ modifies }) => modifies.includes(original.id));
    const grant = applicable
      .filter(({ choice }) => !choice)
      .reduce(
        (altered, { set }) => ({ ...altered, ...set, attacks: Math.max(altered.attacks, set.attacks ?? 0) }),
        original,
      );
    const chosen = applicable
      .filter(({ choice }) => choice)
      .map(modifier => ({ grant: { ...grant, ...modifier.set }, modifier }));
    return [{ grant }, ...chosen];
  });
}
