import type { MachineDefinition, MachineNode } from './definition';

/** How sure it is that a state is active. */
export type Activity = 'certain' | 'possible';

/** Active nodes of a machine, by ID. */
export type ActiveNodes = ReadonlyMap<string, Activity>;

/** Machines that run within a state of another. */
export interface Nested {
  /** The state they run in. */
  host: string;
  /** What they do together, such as the name of an activity. */
  label: string;
  machines: readonly MachineDefinition[];
}

/** The node that encloses the nested machines. */
export const NESTED = 'nested';

/**
 * The ID that a node of a nested machine has in the combined one.
 * @param machine - The ID of the nested machine
 * @param node - The node's own ID, or that of a transition
 * @returns The ID
 */
export const nestedId = (machine: string, node: string): string => `${NESTED}/${machine}/${node}`;

/**
 * Put machines inside a state of another, each as a region of its own, since they run side by side.
 * @param definition - The outer machine
 * @param nested - What to put where
 * @returns The combined machine
 */
export function nestMachines(definition: MachineDefinition, nested: Nested): MachineDefinition {
  const { host, label, machines } = nested;
  if (machines.length === 0) return definition;
  return {
    ...definition,
    nodes: [
      ...definition.nodes,
      { id: NESTED, type: 'state', label, parent: host },
      ...machines.flatMap(({ id: machine, label: name, nodes }): MachineNode[] => [
        { id: nestedId(machine, ''), type: 'region', label: name, parent: NESTED },
        ...nodes.map(node => ({
          ...node,
          id: nestedId(machine, node.id),
          parent: nestedId(machine, node.parent ?? ''),
        })),
      ]),
    ],
    transitions: [
      ...definition.transitions,
      ...machines.flatMap(({ id: machine, transitions }) =>
        transitions.map(transition => ({
          ...transition,
          id: nestedId(machine, transition.id),
          from: nestedId(machine, transition.from),
          to: nestedId(machine, transition.to),
        })),
      ),
    ],
  };
}

/**
 * Find the region that a node is in.
 * @param definition - The machine
 * @param id - The node's ID
 * @returns The nearest region around it, or `undefined` if it is in none
 */
export function regionOf(definition: MachineDefinition, id: string): MachineNode | undefined {
  const node = definition.nodes.find(known => known.id === id);
  if (!node || node.type === 'region') return node;
  return node.parent === undefined ? undefined : regionOf(definition, node.parent);
}

/**
 * Cut a machine down to one of its regions.
 * @param definition - The machine
 * @param region - The region
 * @returns A machine of only what is in the region
 */
export function onlyRegion(definition: MachineDefinition, region: MachineNode): MachineDefinition {
  const within = new Set([region.id]);
  // Whatever encloses a node may come after it.
  for (let size = 0; size !== within.size;) {
    size = within.size;
    for (const { id, parent: enclosing } of definition.nodes) if (within.has(enclosing ?? '')) within.add(id);
  }
  within.delete(region.id);
  return {
    ...definition,
    id: `${definition.id}.${region.id}`,
    label: region.label,
    nodes: definition.nodes
      .filter(({ id }) => within.has(id))
      .map(({ parent: enclosing, ...node }) => ({
        ...node,
        ...(enclosing !== undefined && enclosing !== region.id && { parent: enclosing }),
      })),
    transitions: definition.transitions.filter(({ from, to }) => within.has(from) && within.has(to)),
  };
}

/**
 * Make a state the active one of its region, as while machines run in it.
 * @param definition - The machine
 * @param active - The nodes active otherwise
 * @param host - The state
 * @param certainty - How sure it is
 * @returns The active nodes
 */
export function occupy(
  definition: MachineDefinition,
  active: ActiveNodes,
  host: string,
  certainty: Activity,
): Map<string, Activity> {
  const parentOf = new Map(definition.nodes.map(({ id, parent: enclosing }) => [id, enclosing]));
  const siblings = [...active].filter(([id]) => parentOf.get(id) !== parentOf.get(host));
  return new Map([...siblings, [host, certainty]]);
}
