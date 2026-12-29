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
 * Find the region of a machine that a node is in.
 * @param definition - The machine
 * @param id - The node's ID
 * @returns The outermost region around it, as there can be others within a state of that, or `undefined` if there is none
 */
export function regionOf(definition: MachineDefinition, id: string): MachineNode | undefined {
  const node = definition.nodes.find(known => known.id === id);
  if (!node) return undefined;
  const outer = node.parent === undefined ? undefined : regionOf(definition, node.parent);
  return outer ?? (node.type === 'region' ? node : undefined);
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
 * Make a state the active one of its region, as while machines run in it, and so the states around it of theirs.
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
  const nodes = new Map(definition.nodes.map(node => [node.id, node]));
  const pathTo = (id: string): string[] => {
    const enclosing = nodes.get(id)?.parent;
    return [...(enclosing === undefined ? [] : pathTo(enclosing)), id];
  };
  const path = pathTo(host);
  const isRegion = (id: string | undefined): boolean => nodes.get(id ?? '')?.type === 'region';
  // Regions go on side by side, but of the states beside each other only one is active.
  const goesOn = (id: string): boolean => {
    const other = pathTo(id);
    const parting = path.findIndex((step, depth) => other[depth] !== step);
    return parting === -1 || other[parting] === undefined || isRegion(other[parting]);
  };
  const result = new Map([...active].filter(([id]) => id !== host && goesOn(id)));
  for (const id of path) if (id !== host && !isRegion(id) && !result.has(id)) result.set(id, 'certain');
  return result.set(host, certainty);
}
