import type { MachineDefinition } from './definition';
import type { MachineInstance, Observation } from './runtime';

/** How sure it is that a state is active. */
export type Activity = 'certain' | 'possible';

/** Active nodes of a machine, by ID. */
export type ActiveNodes = ReadonlyMap<string, Activity>;

/** The node that encloses the nested machines. */
export const NESTED = 'nested';

/**
 * The ID that a node of a nested machine has in the combined one.
 * @param machine - The ID of the nested machine
 * @param node - The node's own ID, or that of a transition
 * @returns The ID
 */
export const nestedId = (machine: string, node: string): string => `${NESTED}/${machine}/${node}`;

/** What the engine works with. */
export interface Surroundings {
  /** The definitions, including every one that another of them starts. */
  definitions: readonly MachineDefinition[];
  /** Reads a property of an actor, found by its UUID. */
  read?: (actor: string, path: string) => unknown;
  /** Whether an actor has a condition. */
  hasStatus?: (actor: string, status: string) => boolean | undefined;
  /** Tells whether an event is about an instance, where the actor alone does not say so. It is, if left out. */
  concerns?: (observation: Observation, instance: MachineInstance, definition: MachineDefinition) => boolean;
}

/**
 * Find the active nodes of an instance.
 * @param instance - The instance
 * @returns Whether each surely or possibly is active, by ID
 */
export function activeNodes(instance: MachineInstance): Map<string, Activity> {
  const { possible } = instance;
  const certain = instance.certain && !instance.incomplete;
  const ids = new Set(possible.flatMap(({ active }) => active));
  return new Map(
    [...ids].map(id => [id, certain && possible.every(({ active }) => active.includes(id)) ? 'certain' : 'possible']),
  );
}
