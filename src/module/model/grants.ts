import type { Expression, Provenance } from './definition';

/** What an actor has a limited number of each round, and can pay for attacks with. */
export type Budget = 'action' | 'bonusAction' | 'reaction';

/**
 * Permission to make attacks: where it comes from, what it costs, and what it allows. Taking the Attack action is one
 * grant among others, which is what keeps "took an action" and "made an attack" apart.
 */
export interface AttackGrant {
  id: string;
  label: string;
  /** The dnd5e identifier of the feature or feat that gives the grant. Everybody has it, if left out. */
  feature?: string;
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
