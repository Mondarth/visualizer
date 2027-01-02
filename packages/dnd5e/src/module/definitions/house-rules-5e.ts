import type { ItemGroup, RuleSet } from '@mondarth/visualizer-api';

const words = (id: string): Pick<RuleSet, 'id' | 'label' | 'hint' | 'system' | 'source'> => ({
  id,
  label: `MONDARTH-VISUALIZER-DND5E.HouseRules.Set.${id}.Name`,
  hint: `MONDARTH-VISUALIZER-DND5E.HouseRules.Set.${id}.Hint`,
  system: 'dnd5e',
  source: 'mondarth-visualizer-dnd5e',
});

/** dnd5e's own, for the 2024 and the 2014 rules, and as other tools identify them by their names. */
const HEALING_POTIONS: ItemGroup = {
  label: 'MONDARTH-VISUALIZER-DND5E.HouseRules.Items.healingPotions',
  identifiers: [
    'potion-of-healing',
    ...['greater', 'superior', 'supreme'].flatMap(strength => [
      `${strength}-potion-of-healing`,
      `potion-of-${strength}-healing`,
      `potion-of-healing-${strength}`,
    ]),
  ],
};

/** The sets that come with the module. All of them are off until a GM turns them on. */
export const houseRules5e: readonly RuleSet[] = [
  { ...words('two-reactions'), changes: [{ block: 'vocabulary', table: 'budgets', id: 'reaction', amount: 2 }] },
  {
    ...words('potion-as-action'),
    changes: [
      { block: 'rules', table: 'uses', items: HEALING_POTIONS, cost: 'action' },
      { block: 'formulas', table: 'healing', items: HEALING_POTIONS, cost: 'action', formula: '@healing.most' },
    ],
  },
  {
    ...words('disengage-once'),
    changes: [
      {
        block: 'charts',
        table: 'transitions',
        chart: 'turn-2024',
        transition: {
          id: 'leaving.used',
          from: 'leaving.disengaged',
          to: 'leaving.provoking',
          trigger: { event: 'reach.left', role: 'self' },
        },
      },
    ],
  },
];
