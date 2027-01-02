import type { HouseHealing } from '@module/dnd5e/compare/evidence';
import { activeRuleSets } from '@module/house-rules/settings';
import { budgetFor } from '@module/model/definitions/vocabulary-5e';
import { calculate, parseFormula } from '@module/model/formula';
import { healingUnder } from '@module/model/rule-sets';
import type { Dnd5eActivity, Dnd5eItem } from './types';

/**
 * Work out the most that a roll can give.
 * @param formula - What is rolled
 * @returns The amount, or `undefined` if that cannot be told
 */
export function mostOf(formula: string): number | undefined {
  try {
    return (Roll.create(formula).evaluateSync({ maximize: true }) as { total?: number }).total;
  } catch {
    return undefined;
  }
}

/**
 * Find what the change sets that are on make of the healing from an activity.
 * @param activity - The activity
 * @param activity.type - Its type
 * @param activity.activation - What using it takes
 * @param item - What it belongs to
 * @returns What they change, or `undefined` if they say nothing of its item
 */
export function houseHealingOf(
  { type, activation }: Partial<Dnd5eActivity>,
  item: Partial<Dnd5eItem> | null,
): HouseHealing | undefined {
  const { identifier } = item?.system ?? {};
  if (type !== 'heal' || !identifier) return undefined;
  const changes = healingUnder(activeRuleSets(), identifier);
  const cost = budgetFor(activation?.type);
  const change = changes.find(known => known.cost === cost) ?? changes[0];
  return change && { set: change.set.label, formula: change.formula, cost: change.cost, paid: change.cost === cost };
}

/**
 * Work out what an activity heals under a change set.
 * @param activity - The activity
 * @param activity.labels - With its healing
 * @param formula - What the change set makes of each part
 * @returns Its healing, as rolled where that cannot be worked out
 */
export const healingBy = (
  { labels }: Dnd5eActivity,
  formula: string,
): NonNullable<Dnd5eActivity['labels']['damages']> => {
  const parts = parseFormula(formula);
  return (labels.damages ?? []).map(damage => {
    if (damage.damageType !== 'healing' || !parts) return damage;
    const amount = calculate(parts, id => (id === 'healing.most' ? mostOf(damage.formula ?? '') : undefined));
    return amount === undefined ? damage : { ...damage, formula: `${amount}` };
  });
};
