import type { ActivationEntry, Vocabulary } from '@mondarth/visualizer-api';
import { generalEvents } from '@mondarth/visualizer-api';
import { vocabularyOf } from '@dnd5e/visualizer';

/*
 * What D&D 5e has names for. What dnd5e defines, such as conditions and damage types, is read from dnd5e and not repeated
 * here. Activations, resources and properties have dnd5e's IDs.
 */

// Localization keys.
const event = (id: string): string => `MONDARTH-VISUALIZER-DND5E.Event.${id}`;
const fact = (id: string): string => `MONDARTH-VISUALIZER-DND5E.Fact.${id}`;
const resource = (id: string): { id: string; label: string } => ({
  id,
  label: `MONDARTH-VISUALIZER-DND5E.Resource.${id}`,
});
const property = <Id extends string>(id: Id): { id: Id; label: string } => ({
  id,
  label: `MONDARTH-VISUALIZER-DND5E.Property.${id}`,
});
const roll = (id: string): { id: string; label: string } => ({ id, label: `MONDARTH-VISUALIZER-DND5E.Roll.${id}` });

const category = <Id extends string>(id: Id): { id: Id; label: string; inline: string } => ({
  id,
  label: `MONDARTH-VISUALIZER-DND5E.Category.${id}.Label`,
  inline: `MONDARTH-VISUALIZER-DND5E.Category.${id}.Inline`,
});

/** The paths that charts read or change, and that have a name. */
const PATHS = [
  'system.bonuses.abilities.check',
  'system.bonuses.abilities.save',
  'system.bonuses.abilities.skill',
  'system.bonuses.mwak.attack',
  'system.bonuses.mwak.damage',
  'system.bonuses.rwak.attack',
  'system.bonuses.rwak.damage',
  'system.bonuses.msak.attack',
  'system.bonuses.msak.damage',
  'system.bonuses.rsak.attack',
  'system.bonuses.rsak.damage',
  'system.rolls.attack.bonus',
  'system.rolls.attack.mwak.bonus',
  'system.rolls.attack.rwak.bonus',
  'system.rolls.attack.msak.bonus',
  'system.rolls.attack.rsak.bonus',
  'system.rolls.ability.save.bonus',
  'system.rolls.ability.check.bonus',
  'system.rolls.ability.skill.bonus',
  'system.rolls.damage.mwak.bonus',
  'system.rolls.damage.rwak.bonus',
  'system.rolls.damage.msak.bonus',
  'system.rolls.damage.rsak.bonus',
  'turn.reactions',
  'turn.actions',
  'turn.attacks',
  'turn.longAction',
  'castingTime',
  'spellSlots',
];

const HIT_POINTS = 'system.attributes.hp';

/** What attacks can cost. */
const ATTACK_COSTS = ['action', 'bonusAction', 'reaction', 'none'] as const;
export type AttackCost = (typeof ATTACK_COSTS)[number];

const ATTACK_MODIFIERS = ['normal', 'onlyIfNegative'] as const;
/** Whether the damage of an attack includes the ability modifier. */
export type AttackModifier = (typeof ATTACK_MODIFIERS)[number];

const CAPABILITIES = [
  // It has mastered a weapon with that property.
  'cleave',
  'nick',
  // It has two weapons with the Light property.
  'light-weapons',
  // It has something that costs a Bonus Action.
  'bonus-action',
  // It has spell slots, expended or not.
  'spell-slots',
] as const;
/** What an actor's equipment, spells and activities make possible, where that is not a feature. */
export type Capability = (typeof CAPABILITIES)[number];

/** The vocabulary of the 2024 rules. */
export const dnd5e2024 = {
  id: '2024',
  budgets: [
    {
      ...resource('action'),
      id: 'action',
      plural: fact('Actions'),
      amount: 1,
      counter: 'turn.actions',
      ownTurnOnly: true,
    },
    {
      ...resource('bonusAction'),
      id: 'bonusAction',
      plural: fact('BonusActions'),
      amount: 1,
      counter: 'turn.bonusActions',
      ownTurnOnly: true,
    },
    { ...resource('reaction'), id: 'reaction', plural: fact('Reactions'), amount: 1, counter: 'turn.reactions' },
  ],
  activations: [
    // Nobody has an action in somebody else's turn: it was readied, or allowed as a Reaction by a feature.
    { id: 'action', pays: 'action', paysElsewhere: 'reaction' },
    { id: 'bonus', pays: 'bonusAction' },
    { id: 'reaction', pays: 'reaction' },
    // Casting for longer takes the Action on every turn of it.
    { id: 'minute', paysEachTurn: 'action' },
    { id: 'hour', paysEachTurn: 'action' },
    { id: 'day', paysEachTurn: 'action' },
  ],
  resources: [
    resource('turn.attacks'),
    resource('turn.longAction'),
    // What is left of each part of a Multiattack, how often attacks can still be replaced, and the use of Nick.
    resource('turn.pool'),
    resource('turn.replace'),
    resource('turn.nick'),
    resource('movement'),
    // Whichever budget the spell takes.
    resource('castingTime'),
    resource('spellSlots'),
    resource('itemUses'),
    resource('activityUses'),
    resource('material'),
    resource('hitDice'),
  ],
  events: [
    ...generalEvents,
    // Something that takes several turns, of which nothing is spent and nothing comes before the last.
    { id: 'action.begun', label: event('action-begun') },
    { id: 'roll.attack', label: event('roll-attack') },
    { id: 'roll.save', label: event('roll-save') },
    { id: 'roll.damage', label: event('roll-damage') },
    // From a chat message that is known. `damage.taken` tells of any loss of Hit Points.
    { id: 'damage.applied', label: event('damage-applied') },
    { id: 'damage.taken', label: event('damage-taken'), changes: HIT_POINTS },
    { id: 'healing.received', label: event('healing-received') },
    { id: 'concentration.start', label: event('concentration-start'), status: 'concentrating' },
    // Whoever concentrates lost Hit Points.
    { id: 'concentration.damaged', label: event('concentration-damaged') },
    // Somebody is asked for a save to keep Concentration.
    { id: 'save.requested', label: event('save-requested') },
    { id: 'disengage', label: event('disengage') },
    // In its own turn, without teleporting.
    { id: 'reach.left', label: event('reach-left') },
  ],
  properties: [
    { ...property('hit'), dependsOn: { role: 'target', path: 'system.attributes.ac.value' } },
    property('success'),
    property('ritual'),
    // How a machine ended.
    property('outcome'),
    property('grant'),
    // What alters the way that an attack is made, by choice. `none`, if nothing does.
    property('modifier'),
    property('inAttackAction'),
    // Which part of a Multiattack it is taken to be.
    property('part'),
    property('cost'),
    property('activation'),
    property('identifier'),
    { ...property('spellSlotUsed'), dependsOn: { path: 'spellSlots' } },
    property('weapon'),
    property('baseItem'),
    { ...property('properties'), ofWeapon: 'property' },
    { ...property('mastery'), ofWeapon: 'mastery' },
    property('melee'),
    property('critical'),
    property('killed'),
    property('ownTurn'),
    property('target'),
    property('ability'),
    property('distance'),
    property('item'),
  ],
  rolls: [
    roll('attack'),
    { ...roll('save'), bonus: 'system.abilities.{ability}.save.value' },
    roll('check'),
    roll('damage'),
    roll('initiative'),
  ],
  values: [
    // What was lost at once, whatever took it.
    { id: 'damage', label: 'MONDARTH-VISUALIZER-DND5E.Quantity.damage', from: { event: 'amount' } },
    // Of one part of a healing roll.
    { id: 'healing.most', label: 'MONDARTH-VISUALIZER-DND5E.Quantity.healing-most', from: { event: 'most' } },
  ],
  paths: PATHS.map(id => ({
    id,
    label: `MONDARTH-VISUALIZER-DND5E.Path.${id.replace(/^system\./, '').replaceAll('.', '-')}`,
  })),
  questions: [
    // The ways to make an attack. Each is one that the others are asked about.
    { id: 'attack.way', combine: 'all' },
    { id: 'attack.cost', combine: 'mostSpecific', among: ATTACK_COSTS, otherwise: 'none' },
    // How many attacks each payment allows.
    { id: 'attack.count', combine: 'highest', otherwise: 1 },
    // Whether it counts as made with the Attack action.
    { id: 'attack.inAttackAction', combine: 'mostSpecific', among: [true, false], otherwise: false },
    // How often it can be made, where its cost does not limit that already.
    { id: 'attack.limit', combine: 'mostSpecific', among: ['none', 'turn', 'attackAction'], otherwise: 'none' },
    // Whether its damage includes the ability modifier.
    { id: 'attack.abilityModifier', combine: 'mostSpecific', among: ATTACK_MODIFIERS, otherwise: 'normal' },
    // The parts of a turn that not everybody can use.
    { id: 'turn.part', combine: 'all' },
    // What using an item can cost, besides what its activities say.
    { id: 'use.cost', combine: 'all', among: ATTACK_COSTS },
    // How much each part of its healing gives, if that is not what is rolled.
    { id: 'healing.part', combine: 'mostSpecific' },
  ],
  capabilities: CAPABILITIES,
  health: HIT_POINTS,
  outside: {
    budget: 'action',
    categories: [category('attack'), category('spell')],
  },
} as const satisfies Vocabulary;

/** The vocabulary of the 2014 rules, which have the same names as far as they are used here. */
export const dnd5e2014 = { ...dnd5e2024, id: '2014' } as const satisfies Vocabulary;

/** What an actor has a limited number of each round. */
export type Budget = (typeof dnd5e2024)['budgets'][number]['id'];

/** Something that happens in play, in the terms of 5e. Adapters map hooks and document changes to these. */
export type DomainEvent = (typeof dnd5e2024)['events'][number]['id'];

/** A kind of use that a GM can allow or forbid outside combat. */
export type Category = (typeof dnd5e2024)['outside']['categories'][number]['id'];

/**
 * Make something for each budget.
 * @param make - Makes it
 * @returns What was made, by the ID of the budget
 */
export const eachBudget = <T>(make: (budget: Budget, amount: number) => T): Record<Budget, T> =>
  Object.fromEntries(dnd5e2024.budgets.map(({ id, amount }) => [id, make(id, amount)])) as Record<Budget, T>;

type Activation = ActivationEntry & { pays?: Budget; paysElsewhere?: Budget; paysEachTurn?: Budget };

/**
 * Find the vocabulary that play goes by, with what change sets make of it. Visualizer has to be ready.
 * @returns The vocabulary
 */
export const termsInForce = (): Vocabulary => vocabularyOf('2024') ?? dnd5e2024;

/**
 * Find how many of each budget there are, with what change sets make of it.
 * @returns The amounts
 */
export function amountsInForce(): Record<Budget, number> {
  const { budgets } = termsInForce();
  return eachBudget((budget, usual) => budgets.find(({ id }) => id === budget)?.amount ?? usual);
}

// Change sets cannot name a budget that there is not, which is checked as they are applied.
const activationIn = (terms: Vocabulary, activation: string | null | undefined): Activation | undefined =>
  terms.activations.find(({ id }) => id === activation) as Activation | undefined;

/**
 * Find the budget that an activation takes one of.
 * @param activation - The ID of the activation
 * @param ownTurn - Whether it is used in one's own turn
 * @returns The budget, or `undefined` if it takes none, or takes one on every turn
 */
export function budgetFor(activation: string | null | undefined, ownTurn = true): Budget | undefined {
  const entry = activationIn(termsInForce(), activation);
  return ownTurn ? entry?.pays : (entry?.paysElsewhere ?? entry?.pays);
}

/**
 * Find the budget that an activation takes one of on every turn that it lasts.
 * @param activation - The ID of the activation
 * @returns The budget, or `undefined` if it does not last for several turns
 */
export const budgetEachTurn = (activation: string | null | undefined): Budget | undefined =>
  activationIn(termsInForce(), activation)?.paysEachTurn;

/**
 * Find the activations that take one of a budget in the game system. Charts are written with these, so what is followed on them has
 * to be put in the same terms, whatever change sets make of it.
 * @param budget - The budget
 * @returns The IDs of the activations
 */
export const activationsFor = (budget: Budget): string[] =>
  (dnd5e2024.activations as readonly Activation[]).filter(({ pays }) => pays === budget).map(({ id }) => id);
