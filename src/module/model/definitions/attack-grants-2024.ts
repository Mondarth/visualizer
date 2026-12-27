import type { Expression, Operand, Provenance } from '../definition';
import type { AttackGrant, GrantModifier } from '../grants';

/*
 * What these read from an attack (`event`, and `unlock` for the earlier one):
 *   weapon       the weapon's ID            properties  dnd5e's codes: `lgt`, `two`, `hvy`, `rch`
 *   baseItem     such as `quarterstaff`     mastery     the mastery property used, or null
 *   target       the target's ID            melee, hit, critical, killed, ownTurn   true or false
 *   activation   the activity's activation type
 *
 * Feats outside the SRD use the identifier dnd5e makes from their name.
 */

const rules = (ref: string): Provenance => ({ origin: 'rules', ref: `XPHB, ${ref}` });

// The localization key of a grant's or modifier's name.
const label = (id: string): string => `MONDARTH-VISUALIZER.Grant.${id}`;

const is = (left: Operand, value: string | boolean): Expression => ({
  op: 'compare',
  left,
  is: '=',
  right: { value },
});
const has = (property: string): Expression => ({
  op: 'includes',
  list: { event: 'properties' },
  value: { value: property },
});
const all = (...of: Expression[]): Expression => ({ op: 'all', of });
const any = (...of: Expression[]): Expression => ({ op: 'any', of });
const not = (of: Expression): Expression => ({ op: 'not', of });

const sameWeapon: Expression = { op: 'compare', left: { event: 'weapon' }, is: '=', right: { unlock: 'weapon' } };
const otherWeapon: Expression = not(sameWeapon);
const melee = is({ event: 'melee' }, true);

/** The ways to make attacks under the 2024 rules. */
export const attackGrants2024: readonly AttackGrant[] = [
  {
    id: 'attack-action',
    label: label('attack-action'),
    cost: 'action',
    attacks: 1,
    partOfAttackAction: true,
    allows: not(any(is({ event: 'activation' }, 'bonus'), is({ event: 'activation' }, 'reaction'))),
    abilityModifier: 'normal',
    provenance: rules('Attack [Action]'),
  },
  {
    id: 'light',
    label: label('light'),
    cost: 'bonusAction',
    attacks: 1,
    partOfAttackAction: false,
    limit: 'attackAction',
    unlockedBy: { during: 'attackAction', when: has('lgt') },
    allows: all(has('lgt'), otherWeapon),
    abilityModifier: 'onlyIfNegative',
    provenance: rules('Light'),
  },
  {
    id: 'dual-wielder',
    label: label('dual-wielder'),
    feature: 'dual-wielder',
    cost: 'bonusAction',
    attacks: 1,
    partOfAttackAction: false,
    limit: 'attackAction',
    unlockedBy: { during: 'attackAction', when: has('lgt') },
    allows: all(melee, not(has('two')), otherWeapon),
    abilityModifier: 'onlyIfNegative',
    provenance: rules('Dual Wielder'),
  },
  {
    id: 'cleave',
    label: label('cleave'),
    cost: 'none',
    attacks: 1,
    partOfAttackAction: false,
    limit: 'turn',
    unlockedBy: { during: 'any', when: all(is({ event: 'mastery' }, 'cleave'), melee, is({ event: 'hit' }, true)) },
    // It repeats the attack that unlocked it, so has the same activation. That the second target must be within 5 feet of
    // the first is left out: positions are not part of an attack's data.
    allows: all(
      sameWeapon,
      melee,
      { op: 'compare', left: { event: 'activation' }, is: '=', right: { unlock: 'activation' } },
      { op: 'compare', left: { event: 'target' }, is: '!=', right: { unlock: 'target' } },
    ),
    abilityModifier: 'onlyIfNegative',
    provenance: rules('Cleave'),
  },
  {
    id: 'polearm-master',
    label: label('polearm-master'),
    feature: 'polearm-master',
    cost: 'bonusAction',
    attacks: 1,
    partOfAttackAction: false,
    unlockedBy: {
      during: 'attackAction',
      when: any(
        is({ event: 'baseItem' }, 'quarterstaff'),
        is({ event: 'baseItem' }, 'spear'),
        all(has('hvy'), has('rch')),
      ),
    },
    allows: all(sameWeapon, melee),
    abilityModifier: 'normal',
    provenance: rules('Polearm Master'),
  },
  {
    id: 'great-weapon-master',
    label: label('great-weapon-master'),
    feature: 'great-weapon-master',
    cost: 'bonusAction',
    attacks: 1,
    partOfAttackAction: false,
    unlockedBy: {
      during: 'any',
      when: all(melee, any(is({ event: 'critical' }, true), is({ event: 'killed' }, true))),
    },
    allows: sameWeapon,
    abilityModifier: 'normal',
    provenance: rules('Great Weapon Master'),
  },
  {
    // Opportunity attacks, Retaliation, a readied attack and so on: which of them it was is not told apart. Reactions in
    // the actor's own turn are possible but rare, and would make every other attack ambiguous.
    id: 'reaction',
    label: label('reaction'),
    cost: 'reaction',
    attacks: 1,
    partOfAttackAction: false,
    allows: any(is({ event: 'ownTurn' }, false), is({ event: 'activation' }, 'reaction')),
    abilityModifier: 'normal',
    provenance: rules('Reaction'),
  },
];

const extraAttack = (id: string, ref: string, attacks: number): GrantModifier => ({
  id,
  label: label(id),
  feature: id,
  modifies: ['attack-action'],
  set: { attacks },
  provenance: rules(ref),
});

/** What alters those ways under the 2024 rules. */
export const grantModifiers2024: readonly GrantModifier[] = [
  extraAttack('extra-attack', 'Extra Attack', 2),
  extraAttack('two-extra-attacks', 'Two Extra Attacks', 3),
  extraAttack('three-extra-attacks', 'Three Extra Attacks', 4),
  // A monster's Multiattack says how many attacks it allows only in words, so this is more than any does.
  {
    id: 'multiattack',
    label: label('multiattack'),
    feature: 'multiattack',
    modifies: ['attack-action'],
    set: { attacks: 20 },
    provenance: { origin: 'rules', ref: 'XMM, Multiattack' },
  },
  {
    id: 'nick',
    label: label('nick'),
    modifies: ['light'],
    // The rules do not say which of the two weapons needs the property, so either will do.
    choice: { when: any(is({ event: 'mastery' }, 'nick'), is({ unlock: 'mastery' }, 'nick')), limit: 'turn' },
    set: { cost: 'none', partOfAttackAction: true },
    provenance: rules('Nick'),
  },
  {
    id: 'two-weapon-fighting',
    label: label('two-weapon-fighting'),
    feature: 'two-weapon-fighting',
    modifies: ['light', 'dual-wielder'],
    set: { abilityModifier: 'normal' },
    provenance: rules('Two-Weapon Fighting'),
  },
];
