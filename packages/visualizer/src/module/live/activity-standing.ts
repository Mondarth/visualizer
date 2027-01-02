import type { Standing } from '@module/api/uses';
import { activeNodes, waitsOf } from '@module/engine/run';
import type { Activity } from '@module/model/compose';
import { nestedId } from '@module/model/compose';
import type { MachineDefinition } from '@module/model/definition';
import type { Run } from '@module/model/runtime';

/**
 * Where the machines of an activity stand, going by a run of them.
 * @param machines - The machines, the source's own first
 * @param run - The run
 * @returns The active nodes by the IDs they have when nested, and the one that shows best what is going on. Nothing, if the
 * run is not of these machines
 */
export function runStanding(machines: readonly MachineDefinition[], run: Run): Standing | undefined {
  const active = new Map<string, Activity>();
  // Each target has a run of its own of the same machine, which is drawn once.
  // Of what an actor is only ever in one of, such as Concentration, the last is the one that counts.
  const singles = machines.filter(({ single }) => single).map(({ id }) => id);
  for (const instance of run.instances) {
    const { definition } = instance;
    if (singles.includes(definition) && run.instances.findLast(other => other.definition === definition) !== instance)
      continue;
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
    .filter(({ kind, single }) => kind === 'lifecycle' || single)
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
