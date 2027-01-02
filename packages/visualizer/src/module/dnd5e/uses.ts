import type { FollowedUse, Standing, UseReader } from '@module/api/uses';
import type { Activity } from '@module/model/compose';
import { nestedId } from '@module/model/compose';
import type { MachineDefinition, Wait } from '@module/model/definition';
import { concentration2024 } from '@module/model/definitions/hold-person-2024';
import { isLongAction, progressOf } from '@module/model/definitions/long-action';
import type { Observation } from '@module/model/runtime';

/**
 * Tell whether an event is about the effect that keeps charts waiting until all their turns are taken.
 * @param watched - The charts
 * @param watched.casting - The ID of that effect
 * @param observation - The event
 * @returns Whether it is
 */
const isCasting = ({ casting }: FollowedUse, observation: Observation): boolean =>
  casting !== undefined && String(observation.data['effect']).endsWith(`.${casting}`);

/**
 * Tell whether an event is about a machine, where the actor alone does not say so. An actor can be under several effects,
 * and roll for several things.
 * @param watched - The charts that the machine is one of
 * @param definition - The machine
 * @param observation - The event
 * @returns Whether it is
 */
function concerns(watched: FollowedUse, definition: MachineDefinition, observation: Observation): boolean {
  const { event, card, data } = observation;
  const { item } = watched.activity;
  const sources = (data['sources'] ?? []) as string[];

  if (definition.id === concentration2024.id) {
    // It starts before the card is made, or after it. Either way, a spell does not end the Concentration on itself.
    if (event === 'concentration.start') return !sources.includes(item);
    if (event === 'effect.removed' || event === 'duration.expired') {
      // The Concentration for casting makes way for that on the spell itself.
      if (isCasting(watched, observation)) return progressOf(watched.run)?.underway === true;
      return ((data['statuses'] ?? []) as string[]).includes('concentrating') && sources.includes(item);
    }
    return event !== 'roll.save' || data['kind'] === 'concentration';
  }
  // What begins it takes the Action for it, not from it.
  if (isLongAction(definition.id)) {
    if (event === 'effect.removed') return isCasting(watched, observation);
    return event !== 'activity.use' || card !== watched.card;
  }
  if (definition.kind === 'effect') {
    return !['effect.removed', 'duration.expired'].includes(event) || sources.includes(definition.id);
  }
  if (event === 'effect.applied') {
    return watched.definitions.some(({ id, kind }) => kind === 'effect' && sources.includes(id));
  }
  if (event === 'area.placed') return data['item'] === item;
  return card === undefined || card === watched.card;
}

/**
 * Where the machines of an activity stand, going by who it is waiting for.
 * @param machines - The machines of it, the source's own first
 * @param waitsFor - What it is waiting for. Nothing, once it is done
 * @returns The active nodes by the IDs they have when nested, and the one that shows best what is going on
 */
function standingOf(machines: readonly MachineDefinition[], waitsFor: Wait | undefined): Standing {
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

/** Knows the charts that 5e has for what is used. */
export const uses5e: UseReader = {
  concerns,
  progressOf,
  isReady: ({ instances }) =>
    instances[0]?.possible.some(({ active }) => active.some(id => id.endsWith('.ready'))) === true,
  standingOf,
};
