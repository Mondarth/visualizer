import type { ActivityAddress, Circumstances } from '@module/api/documents';
import { localize } from '@module/lib/localize';
import type { MachineDefinition } from '@module/model/definition';
import { healingBy, houseHealingOf } from './healing';
import { longActionsOf } from './long-action';
import { translateActivity } from './translate-activity';
import type { Dnd5eItem } from './types';

/**
 * Make the machines of an activity, going by the item as it is now.
 * @param activity - Where to find it
 * @param activity.item - The UUID of its item
 * @param activity.id - Its own ID
 * @param when - How it is used
 * @param when.inTurns - Whether that is in combat. Without turns nothing counts those that it takes
 * @param when.held - Whether the module makes it wait for the last of them
 * @returns The machines, the source's own first. None, if it is no longer there
 */
export async function findMachines(
  { item, id }: ActivityAddress,
  { inTurns = true, held = false }: Circumstances = {},
): Promise<MachineDefinition[]> {
  const owner = fromUuidSync(item) as unknown as Dnd5eItem | null;
  const system = owner?.system;
  const activity = [...(system?.activities ?? [])].find(known => known.id === id);
  if (!activity) return [];
  const house = houseHealingOf(activity, owner);
  return translateActivity(activity, {
    ruleset: system?.source?.rules === '2014' ? '2014' : '2024',
    text: localize,
    long: inTurns ? longActionsOf(activity) : {},
    held,
    ...(house?.paid && { damages: healingBy(activity, house.formula) }),
  });
}
