import type { Activity } from '@module/model/compose';
import { nestedId } from '@module/model/compose';
import type { MachineDefinition, Wait } from '@module/model/definition';
import { concentration2024 } from '@module/model/definitions/hold-person-2024';

/**
 * Where the machines of an activity stand, going by who it is waiting for.
 * @param machines - The machines that `translateActivity` made of it, the source's own first
 * @param waitsFor - What it is waiting for. Nothing, once it is done
 * @returns The active nodes by the IDs they have when nested, and the one that shows best what is going on
 */
export function activityStanding(
  machines: readonly MachineDefinition[],
  waitsFor: Wait | undefined,
): { active: Map<string, Activity>; focus?: string } {
  const [source] = machines;
  const target = machines.find(({ id }) => id === `${source?.id ?? ''}.target`);
  const active = new Map<string, Activity>();
  const enter = (machine: MachineDefinition | undefined, nodes: string[]): string | undefined => {
    const present = nodes.filter(node => machine?.nodes.some(({ id }) => id === node));
    const ids = present.map(node => nestedId(machine?.id ?? '', node));
    for (const id of ids) active.set(id, ids.length > 1 ? 'possible' : 'certain');
    return ids[0];
  };

  let steps = ['done'];
  if (waitsFor?.for === 'roll') steps = [waitsFor.role === 'source' ? 'attacking' : 'resisting'];
  else if (waitsFor) steps = ['hit.apply', 'failed.apply', 'saved.apply', 'apply'];
  const placing = waitsFor?.for === 'placement';
  const inSource = enter(source, [placing ? 'placing' : waitsFor ? 'resolve' : 'done']);
  const inTarget = placing ? undefined : enter(target, steps);
  // dnd5e starts concentration as the activity is used, before anything else happens.
  if (waitsFor) {
    enter(
      machines.find(({ id }) => id === concentration2024.id),
      ['concentrating'],
    );
  }
  const step = inTarget ?? inSource;
  return { active, ...(step !== undefined && { focus: step }) };
}
