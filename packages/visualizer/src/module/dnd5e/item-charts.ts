import type { ItemCharts } from '@module/api/documents';
import { activeRuleSets } from '@module/house-rules/settings';
import { LANG, localize } from '@module/lib/localize';
import type { MachineDefinition } from '@module/model/definition';
import { multiattackChart } from '@module/model/definitions/multiattack';
import type { Budget } from '@module/model/definitions/vocabulary-5e';
import { budgetFor, dnd5e2024 } from '@module/model/definitions/vocabulary-5e';
import { UNKNOWN_MULTIATTACK } from '@module/model/multiattack';
import { usesUnder } from '@module/model/rule-sets';
import { budgetIn } from '@module/model/vocabulary';
import { healingBy, houseHealingOf } from './healing';
import { holdsCasting } from './hold-casting';
import { longActionsOf } from './long-action';
import { multiattackIn } from './read-multiattack';
import { translateActivity } from './translate-activity';
import type { Dnd5eActivity, Dnd5eItem } from './types';

/**
 * Describe the ways to use the item that change sets add, and that none of its activities is for.
 * @param item - The item
 * @param activities - Its activities
 * @param describe - Makes the machines of one
 * @returns The ways
 */
async function otherUses(
  item: Dnd5eItem,
  activities: Dnd5eActivity[],
  describe: (activity: Dnd5eActivity, damages?: Dnd5eActivity['labels']['damages']) => Promise<MachineDefinition[]>,
): Promise<ItemCharts[]> {
  const costOf = ({ activation }: Dnd5eActivity): Budget | undefined => budgetFor(activation?.type);
  const healing = activities.filter(({ type }) => type === 'heal');
  const [first] = healing;
  if (!first) return [];
  const uses = usesUnder(activeRuleSets(), item.system.identifier ?? '');
  const missing = uses.filter(({ cost }) => !healing.some(activity => costOf(activity) === cost));
  return Promise.all(
    missing.map(async ({ cost, set }) => {
      const label = localize(budgetIn(dnd5e2024, cost)?.label ?? cost);
      const house = houseHealingOf({ type: 'heal', activation: { type: cost } }, item);
      return {
        id: `${first.uuid}.${cost}`,
        name: localize(`${LANG}.HouseRules.Use`, { name: first.name, cost: label }),
        machines: await describe(first, house?.paid ? healingBy(first, house.formula) : undefined),
        note: localize(`${LANG}.HouseRules.Missing`, { set: localize(set.label), cost: label }),
      };
    }),
  );
}

/**
 * Make the charts of all that can be done with an item.
 * @param item - The item
 * @returns The charts: of its Multiattack, of its activities, and of what change sets add
 */
export async function chartsOf(item: Dnd5eItem): Promise<ItemCharts[]> {
  const ruleset = item.system.source?.rules === '2014' ? '2014' : '2024';
  const plan = multiattackIn(item);
  // Of a Multiattack, dnd5e only knows that it is used. What it allows is read from its description.
  const multiattack = plan && {
    id: item.uuid,
    name: item.name,
    machines: [multiattackChart(plan, localize)],
    ...(plan === UNKNOWN_MULTIATTACK && { note: localize(`${LANG}.Diagram.UnreadMultiattack`) }),
  };
  const used = [...(item.system.activities ?? [])].filter(({ type }) => !plan || type !== 'utility');
  const describe = (activity: Dnd5eActivity, damages?: Dnd5eActivity['labels']['damages']) =>
    translateActivity(activity, {
      ruleset,
      text: localize,
      long: longActionsOf(activity),
      held: holdsCasting(),
      damages,
    });
  const translated: ItemCharts[] = await Promise.all(
    used.map(async activity => {
      const house = houseHealingOf(activity, item);
      const { uuid: id, name } = activity;
      if (!house?.paid) return { id, name, machines: await describe(activity) };
      const note = localize(`${LANG}.HouseRules.Applies`, { set: localize(house.set) });
      return { id, name, machines: await describe(activity, healingBy(activity, house.formula)), note };
    }),
  );
  return [...(multiattack ? [multiattack] : []), ...translated, ...(await otherUses(item, used, describe))];
}
