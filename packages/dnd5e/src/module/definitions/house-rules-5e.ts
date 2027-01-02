import type { Expression, RuleSet } from '@mondarth/visualizer-api';

const words = (id: string): Pick<RuleSet, 'id' | 'label' | 'hint' | 'kind' | 'system' | 'source'> => ({
  id,
  label: `MONDARTH-VISUALIZER-DND5E.HouseRules.Set.${id}.Name`,
  hint: `MONDARTH-VISUALIZER-DND5E.HouseRules.Set.${id}.Hint`,
  kind: 'homebrew',
  system: 'dnd5e',
  source: 'mondarth-visualizer-dnd5e',
});

const is = (property: string, value: string): Expression => ({
  op: 'compare',
  left: { event: property },
  is: '=',
  right: { value },
});

/** Whether an item is a healing potion, by dnd5e's own identifiers for both editions, and those that other tools make of the names. */
const isHealingPotion: Expression = {
  op: 'any',
  of: [
    'potion-of-healing',
    ...['greater', 'superior', 'supreme'].flatMap(strength => [
      `${strength}-potion-of-healing`,
      `potion-of-${strength}-healing`,
      `potion-of-healing-${strength}`,
    ]),
  ].map(identifier => is('identifier', identifier)),
};

/** The sets that come with the module. All of them are off until a GM turns them on. */
export const houseRules5e: readonly RuleSet[] = [
  {
    ...words('two-reactions'),
    changes: [
      { block: 'vocabulary', table: 'budgets', id: 'reaction', do: 'change', value: { amount: 2 }, was: { amount: 1 } },
    ],
  },
  {
    ...words('potion-as-action'),
    changes: [
      {
        block: 'rules',
        table: 'rules',
        id: 'healing-potion.use',
        do: 'add',
        value: {
          label: 'MONDARTH-VISUALIZER-DND5E.HouseRules.Rule.potion-use',
          about: ['use'],
          when: isHealingPotion,
          gives: { 'use.cost': { value: 'action' } },
        },
      },
      {
        block: 'rules',
        table: 'rules',
        id: 'healing-potion.most',
        do: 'add',
        value: {
          label: 'MONDARTH-VISUALIZER-DND5E.HouseRules.Rule.potion-most',
          about: ['healing'],
          when: { op: 'all', of: [isHealingPotion, is('cost', 'action')] },
          gives: { 'healing.part': { formula: '@healing.most' } },
        },
      },
    ],
  },
  {
    ...words('disengage-once'),
    changes: [
      {
        block: 'charts',
        table: 'transitions',
        chart: 'turn-2024',
        id: 'leaving.used',
        do: 'add',
        value: {
          from: 'leaving.disengaged',
          to: 'leaving.provoking',
          trigger: { event: 'reach.left', role: 'self' },
        },
      },
    ],
  },
];
