import { localize } from '@module/lib/localize';
import type { MachineDefinition } from '@module/model/definition';
import { translateActivity } from './translate-activity';
import type { Dnd5eItem } from './types';

/**
 * Make the machines of an activity, going by the item as it is now.
 * @param activity - Where to find it
 * @param activity.item - The UUID of its item
 * @param activity.id - Its own ID
 * @returns The machines, the source's own first. None, if it is no longer there
 */
export async function findMachines({ item, id }: { item: string; id: string }): Promise<MachineDefinition[]> {
  const system = (fromUuidSync(item) as unknown as Dnd5eItem | null)?.system;
  const activity = [...(system?.activities ?? [])].find(known => known.id === id);
  if (!activity) return [];
  return translateActivity(activity, { ruleset: system?.source?.rules === '2014' ? '2014' : '2024', text: localize });
}
