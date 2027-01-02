import type { GeneralEvent, Needs } from '@mondarth/visualizer-api';

/*
 * What this module's code relies on by name. The editions in `src/sets` have to have all of it, and no change set can take any of it
 * away. Visualizer checks that as it loads the module. So the code can only use names that are listed here, and every name that is
 * listed here exists.
 */

const BUDGETS = ['action', 'bonusAction', 'reaction'] as const;
/** What an actor has a limited number of each round. */
export type Budget = (typeof BUDGETS)[number];

const EVENTS = [
  'action.begun',
  'roll.attack',
  'roll.save',
  'roll.damage',
  'damage.applied',
  'damage.taken',
  'healing.received',
  'concentration.start',
  'concentration.damaged',
  'save.requested',
  'disengage',
  'reach.left',
] as const;
/** Something that happens in play, in the terms of 5e. Adapters map hooks and document changes to these. */
export type DomainEvent = GeneralEvent | (typeof EVENTS)[number];

const CAPABILITIES = ['cleave', 'nick', 'light-weapons', 'bonus-action', 'spell-slots'] as const;
/** What an actor's equipment, spells and activities make possible, where that is not a feature. */
export type Capability = (typeof CAPABILITIES)[number];

const CATEGORIES = ['attack', 'spell'] as const;
/** A kind of use that a GM can allow or forbid outside combat. */
export type Category = (typeof CATEGORIES)[number];

/** What attacks can cost. */
export type AttackCost = Budget | 'none';
/** Whether the damage of an attack includes the ability modifier. */
export type AttackModifier = 'normal' | 'onlyIfNegative';

/** The DC of the save to keep Concentration after damage. */
export const CONCENTRATION_DC = 'concentration.dc';

/** What the code relies on in every edition. */
export const needs5e = {
  budgets: BUDGETS,
  events: EVENTS,
  capabilities: CAPABILITIES,
  categories: CATEGORIES,
  questions: [
    'attack.way',
    'attack.cost',
    'attack.count',
    'attack.inAttackAction',
    'attack.limit',
    'attack.abilityModifier',
    'turn.part',
    'use.cost',
    'healing.part',
  ],
  formulas: [CONCENTRATION_DC],
} as const satisfies Needs;
