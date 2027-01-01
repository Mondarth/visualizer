import type { Expression, Operand, Provenance } from '../definition';
import type { Rule } from '../rules';

/*
 * The rules of the turn. What those about attacks read from an attack (`event`, and `unlock` for the earlier one):
 *   weapon       the weapon's ID            properties  dnd5e's codes: `lgt`, `two`, `hvy`, `rch`
 *   baseItem     such as `quarterstaff`     mastery     the mastery property used, or null
 *   target       the target's ID            melee, hit, critical, killed, ownTurn   true or false
 *   activation   the activity's activation type
 *
 * Feats outside the SRD use the identifier dnd5e makes from their name.
 */

const rules = (ref: string): Provenance => ({ origin: 'rules', ref: `XPHB, ${ref}` });

// Localization keys.
const label = (id: string): string => `MONDARTH-VISUALIZER.Grant.${id}`;
const turn = (name: string): string => `MONDARTH-VISUALIZER.Turn.${name}`;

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

const give = (value: string | number | boolean): Operand => ({ value });
const inAttackAction = { answering: { 'attack.inAttackAction': true } };

/**
 * Make a rule that brings a way to attack.
 * @param id - Its ID
 * @param ref - Where the rules have it
 * @param rule - What it takes and gives
 * @returns The rule
 */
const way = (id: string, ref: string, rule: Omit<Rule, 'id' | 'label' | 'about' | 'provenance'>): Rule => ({
  id,
  label: label(id),
  about: [id],
  ...rule,
  gives: { 'attack.way': give(id), ...(rule.unlockedBy && { 'turn.part': give(`grant.${id}`) }), ...rule.gives },
  provenance: rules(ref),
});

/**
 * Make a rule that lets the Attack action allow more attacks. The numbers do not add up.
 * @param id - The identifier of the feature that brings it
 * @param ref - Where the rules have it
 * @param attacks - How many it allows
 * @returns The rule
 */
const extraAttack = (id: string, ref: string, attacks: number): Rule => ({
  id,
  label: label(id),
  about: ['attack-action'],
  scope: { feature: id },
  gives: { 'attack.count': give(attacks) },
  provenance: rules(ref),
});

/** The rules of 2024 that decide what a turn has, in the order that its parts are drawn in. */
export const rules2024: readonly Rule[] = [
  way('attack-action', 'Attack [Action]', {
    when: not(any(is({ event: 'activation' }, 'bonus'), is({ event: 'activation' }, 'reaction'))),
    gives: { 'attack.cost': give('action'), 'attack.inAttackAction': give(true) },
  }),
  {
    id: 'bonus-action',
    label: turn('BonusAction'),
    about: ['bonus-action'],
    scope: { needs: 'bonus-action' },
    gives: { 'turn.part': give('bonus') },
    provenance: rules('p15, Bonus Actions'),
  },
  way('light', 'Light', {
    scope: { needs: 'light-weapons' },
    unlockedBy: { ...inAttackAction, when: has('lgt') },
    when: all(has('lgt'), otherWeapon),
    gives: {
      'attack.cost': give('bonusAction'),
      'attack.limit': give('attackAction'),
      'attack.abilityModifier': give('onlyIfNegative'),
    },
  }),
  way('dual-wielder', 'Dual Wielder', {
    scope: { feature: 'dual-wielder' },
    unlockedBy: { ...inAttackAction, when: has('lgt') },
    when: all(melee, not(has('two')), otherWeapon),
    gives: {
      'attack.cost': give('bonusAction'),
      'attack.limit': give('attackAction'),
      'attack.abilityModifier': give('onlyIfNegative'),
    },
  }),
  way('cleave', 'Cleave', {
    scope: { needs: 'cleave' },
    unlockedBy: { when: all(is({ event: 'mastery' }, 'cleave'), melee, is({ event: 'hit' }, true)) },
    // It repeats the attack that unlocked it, so has the same activation. That the second target must be within 5 feet of
    // the first is left out: positions are not part of an attack's data.
    when: all(
      sameWeapon,
      melee,
      { op: 'compare', left: { event: 'activation' }, is: '=', right: { unlock: 'activation' } },
      { op: 'compare', left: { event: 'target' }, is: '!=', right: { unlock: 'target' } },
    ),
    gives: { 'attack.limit': give('turn'), 'attack.abilityModifier': give('onlyIfNegative') },
  }),
  way('polearm-master', 'Polearm Master', {
    scope: { feature: 'polearm-master' },
    unlockedBy: {
      ...inAttackAction,
      when: any(
        is({ event: 'baseItem' }, 'quarterstaff'),
        is({ event: 'baseItem' }, 'spear'),
        all(has('hvy'), has('rch')),
      ),
    },
    when: all(sameWeapon, melee),
    gives: { 'attack.cost': give('bonusAction') },
  }),
  way('great-weapon-master', 'Great Weapon Master', {
    scope: { feature: 'great-weapon-master' },
    unlockedBy: { when: all(melee, any(is({ event: 'critical' }, true), is({ event: 'killed' }, true))) },
    when: sameWeapon,
    gives: { 'attack.cost': give('bonusAction') },
  }),
  // Opportunity attacks, Retaliation, a readied attack and so on: which of them it was is not told apart. Reactions in
  // the actor's own turn are possible but rare, and would make every other attack ambiguous.
  way('reaction', 'Reaction', {
    when: any(is({ event: 'ownTurn' }, false), is({ event: 'activation' }, 'reaction')),
    gives: { 'attack.cost': give('reaction') },
  }),
  {
    id: 'action-surge',
    label: turn('ActionSurge'),
    about: ['action-surge'],
    scope: { feature: 'action-surge' },
    gives: { 'turn.part': give('surge') },
    provenance: rules('Action Surge'),
  },
  {
    id: 'spell-slot',
    label: turn('SpellSlot'),
    about: ['spell-slot'],
    scope: { needs: 'spell-slots' },
    gives: { 'turn.part': give('slot') },
    provenance: rules('p236, One Spell with a Spell Slot per Turn'),
  },
  extraAttack('extra-attack', 'Extra Attack', 2),
  extraAttack('two-extra-attacks', 'Two Extra Attacks', 3),
  extraAttack('three-extra-attacks', 'Three Extra Attacks', 4),
  {
    id: 'nick',
    label: label('nick'),
    about: ['light'],
    scope: { needs: 'nick' },
    // The rules do not say which of the two weapons needs the property, so either will do.
    when: any(is({ event: 'mastery' }, 'nick'), is({ unlock: 'mastery' }, 'nick')),
    optional: { limit: 'turn' },
    gives: { 'attack.cost': give('none'), 'attack.inAttackAction': give(true) },
    provenance: rules('Nick'),
  },
  {
    id: 'two-weapon-fighting',
    label: label('two-weapon-fighting'),
    about: ['light', 'dual-wielder'],
    scope: { feature: 'two-weapon-fighting' },
    gives: { 'attack.abilityModifier': give('normal') },
    provenance: rules('Two-Weapon Fighting'),
  },
];
