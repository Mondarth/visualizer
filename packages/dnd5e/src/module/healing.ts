import type { Operand } from '@mondarth/visualizer-api';
import type { HouseHealing } from '@dnd5e/compare/evidence';
import type { Budget } from '@dnd5e/definitions/vocabulary-5e';
import { budgetFor, dnd5e2024 } from '@dnd5e/definitions/vocabulary-5e';
import { ask, readOperand } from '@dnd5e/visualizer';
import type { Dnd5eActivity, Dnd5eItem } from './types';
import { editionOf, featuresOf } from './types';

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
 * Ask the rules something about the use of an item.
 * @param item - The item
 * @param question - The ID of the question
 * @param about - What the rules have to be about
 * @param cost - The ID of the budget that the use takes one of
 * @returns The answer
 */
function askAbout(
  item: Partial<Dnd5eItem>,
  question: string,
  about: string,
  cost: string | null = null,
): ReturnType<typeof ask> {
  const features = item.actor ? featuresOf(item.actor) : new Set<string>();
  const event = { identifier: item.system?.identifier, cost };
  return ask(editionOf(item), question, { about, abilities: { features }, context: { event } });
}

/**
 * Find the ways to use an item that change sets add.
 * @param item - The item
 * @returns What each costs, with the name of the set that it comes from
 */
export function otherCostsOf(item: Dnd5eItem): { cost: Budget; set: string }[] {
  const { value, from } = askAbout(item, 'use.cost', 'use');
  // The vocabulary lists the answers that there can be. Of several sets, the one that decides was applied last.
  const sets = new Map((value as Budget[]).map((cost, index) => [cost, from[index]?.provenance.ref ?? '']));
  return [...sets].map(([cost, set]) => ({ cost, set }));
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
  if (type !== 'heal' || !item?.system?.identifier) return undefined;
  const paid = budgetFor(activation?.type);
  const others = dnd5e2024.budgets.map(({ id }) => id).filter(id => id !== paid);
  for (const cost of [...(paid ? [paid] : []), ...others]) {
    const [rule] = askAbout(item, 'healing.part', 'healing', cost).from;
    const part = rule?.gives['healing.part'];
    if (part) return { set: rule.provenance.ref, part, cost, paid: cost === paid };
  }
  return undefined;
}

/**
 * Work out what an activity heals under a change set.
 * @param activity - The activity
 * @param activity.labels - With its healing
 * @param part - What the change set makes of each part
 * @returns Its healing, as rolled where that cannot be worked out
 */
export const healingBy = ({ labels }: Dnd5eActivity, part: Operand): NonNullable<Dnd5eActivity['labels']['damages']> =>
  (labels.damages ?? []).map(damage => {
    if (damage.damageType !== 'healing') return damage;
    const amount = readOperand(part, { ruleset: '2024', event: { most: mostOf(damage.formula ?? '') } });
    return typeof amount === 'number' ? { ...damage, formula: `${amount}` } : damage;
  });
