import type { RuleSet } from '../rule-sets';

const words = (id: string): Pick<RuleSet, 'id' | 'label' | 'hint' | 'system' | 'source'> => ({
  id,
  label: `MONDARTH-VISUALIZER.HouseRules.Set.${id}.Name`,
  hint: `MONDARTH-VISUALIZER.HouseRules.Set.${id}.Hint`,
  system: 'dnd5e',
  source: 'mondarth-visualizer',
});

/** The sets that come with the module. All of them are off until a GM turns them on. */
export const houseRules5e: readonly RuleSet[] = [
  { ...words('two-reactions'), changes: [{ block: 'vocabulary', table: 'budgets', id: 'reaction', amount: 2 }] },
];
