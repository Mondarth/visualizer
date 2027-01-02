import type { Expression, Provenance, Rule, Scope } from '@mondarth/visualizer-api';
import { combine } from '@module/dnd5e/visualizer';
import type { AttackCost, AttackModifier, Budget } from '@module/dnd5e/definitions/vocabulary-5e';
import { dnd5e2024 } from '@module/dnd5e/definitions/vocabulary-5e';

/** What an actor can cast spells with. */
export interface Casting {
  /** What the spells it can spend a slot on cost. */
  costs: ReadonlySet<Budget>;
  /** Whether it has any slot left. */
  slotsLeft: boolean;
}

/**
 * Permission to make attacks, as the rules together make it: where it comes from, what it costs, and what it allows. Taking the
 * Attack action is one grant among others, which is what keeps "took an action" and "made an attack" apart.
 */
export interface AttackGrant {
  id: string;
  label: string;
  /** Who has it. An attack made with it by somebody without the capability it needs still counts. */
  scope: Scope;
  cost: AttackCost;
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
  abilityModifier: AttackModifier;
  provenance: Provenance;
}

/** One way of using a grant: as it is, or altered by a rule used by choice. */
export interface GrantOption {
  grant: AttackGrant;
  modifier?: Rule;
}

/** The question that a rule answers if it brings a way to attack. */
const WAY = 'attack.way';

/**
 * Work out what rules make of a way to attack.
 * @param way - The rule that brings it
 * @param rules - All rules that apply to it
 * @returns The grant
 */
function grantFrom(way: Rule, rules: readonly Rule[]): AttackGrant {
  const { id, label, scope = {}, when: allows, unlockedBy, provenance } = way;
  // What the vocabulary lists as possible answers is checked as the rules are registered.
  const answers = Object.fromEntries(
    dnd5e2024.questions.map(question => [question.id, combine(question, rules, dnd5e2024).value]),
  );
  const limit = answers['attack.limit'] as 'none' | 'turn' | 'attackAction';
  return {
    id,
    label,
    scope,
    cost: answers['attack.cost'] as AttackCost,
    attacks: answers['attack.count'] as number,
    partOfAttackAction: answers['attack.inAttackAction'] as boolean,
    ...(limit !== 'none' && { limit }),
    ...(unlockedBy && {
      unlockedBy: {
        during: unlockedBy.answering?.['attack.inAttackAction'] === true ? 'attackAction' : 'any',
        when: unlockedBy.when,
      },
    }),
    ...(allows && { allows }),
    abilityModifier: answers['attack.abilityModifier'] as AttackModifier,
    provenance,
  };
}

/**
 * Find every way to attack, as it is without anything that alters it.
 * @param rules - The rules
 * @returns The grants
 */
export const grantsIn = (rules: readonly Rule[]): AttackGrant[] =>
  rules.filter(({ gives }) => WAY in gives).map(way => grantFrom(way, [way]));

/**
 * The grants an actor has, with what always applies to them already applied. What a rule needs besides a feature is left out of
 * account, as an attack that was made was possible, whatever the character sheet says.
 * @param rules - The rules
 * @param features - The identifiers of the actor's features
 * @returns Each way the actor can use a grant
 */
export function grantOptions(rules: readonly Rule[], features: ReadonlySet<string>): GrantOption[] {
  const held = rules.filter(({ scope }) => scope?.feature === undefined || features.has(scope.feature));
  return held
    .filter(({ gives }) => WAY in gives)
    .flatMap(way => {
      const applicable = held.filter(({ about }) => about.includes(way.id));
      const always = applicable.filter(({ optional }) => !optional);
      return [
        { grant: grantFrom(way, always) },
        ...applicable
          .filter(({ optional }) => optional)
          .map(modifier => ({ grant: grantFrom(way, [...always, modifier]), modifier })),
      ];
    });
}
