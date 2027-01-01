import { activeNodes, waitsOf } from '@module/engine/run';
import type { Activity } from '@module/model/compose';
import { nestedId } from '@module/model/compose';
import type { MachineDefinition, Wait } from '@module/model/definition';
import { concentration2024 } from '@module/model/definitions/hold-person-2024';
import type { Run } from '@module/model/runtime';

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

/**
 * Where the machines of an activity stand, going by a run of them.
 * @param machines - The machines, the source's own first
 * @param run - The run
 * @returns The active nodes by the IDs they have when nested, and the one that shows best what is going on. Nothing, if the
 * run is not of these machines
 */
export function runStanding(
  machines: readonly MachineDefinition[],
  run: Run,
): { active: Map<string, Activity>; focus?: string } | undefined {
  const active = new Map<string, Activity>();
  // Each target has a run of its own of the same machine, which is drawn once.
  // What was held for casting is over once the spell has its own.
  const concentrations = run.instances.filter(({ definition }) => definition === concentration2024.id);
  for (const instance of run.instances) {
    if (concentrations.slice(0, -1).includes(instance)) continue;
    const nodes = machines.find(({ id }) => id === instance.definition)?.nodes ?? [];
    for (const [node, activity] of activeNodes(instance)) {
      if (!nodes.some(({ id }) => id === node)) continue;
      const nested = nestedId(instance.definition, node);
      if (active.get(nested) !== 'certain') active.set(nested, activity);
    }
  }
  if (active.size === 0) return undefined;

  const definitionOf = (instance: string): string => run.instances.find(({ id }) => id === instance)?.definition ?? '';
  // What lasts, such as Concentration, waits for something else than what is being done.
  const steps = new Set(machines.filter(({ kind }) => kind === 'activity').map(({ id }) => id));
  const waiting = waitsOf(run, machines)
    .filter(({ instance }) => steps.has(definitionOf(instance)))
    .map(({ instance, node }) => nestedId(definitionOf(instance), node));
  const last = [...steps]
    .toReversed()
    .flatMap(id => [...active.keys()].filter(key => key.startsWith(nestedId(id, ''))));
  const step = waiting[0] ?? last[0];
  return { active, ...(step !== undefined && { focus: step }) };
}

/**
 * Find the charts of ways in which something was not used, such as casting it as a ritual.
 * @param machines - The machines of the activity
 * @param run - The run of them, if there is one
 * @returns Their IDs as text, which stays the same for as long as they do
 */
export const waysNotTaken = (machines: readonly MachineDefinition[], run: Run | undefined): string =>
  machines
    .filter(({ id, kind }) => kind === 'lifecycle' || id === concentration2024.id)
    .filter(({ id }) => run?.instances.every(({ definition }) => definition !== id))
    .map(({ id }) => id)
    .join(' ');

/**
 * Leave out charts.
 * @param machines - The machines
 * @param ids - What `waysNotTaken` found
 * @returns The others
 */
export const withoutWays = (machines: readonly MachineDefinition[], ids: string): readonly MachineDefinition[] =>
  machines.filter(({ id }) => !ids.split(' ').includes(id));
