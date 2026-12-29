import type { MachineDefinition, MachineNode, Transition } from '@module/model/definition';

/** A definition, prepared for finding one's way in it. */
export interface Chart {
  definition: MachineDefinition;
  node: (id: string) => MachineNode | undefined;
  /** The IDs from the outermost node that encloses a node to the node itself. */
  path: (id: string) => readonly string[];
  children: (id: string | undefined) => readonly MachineNode[];
  /** The transitions out of a node, in the order in which they are tried. */
  leaving: (id: string) => readonly Transition[];
}

const charts = new WeakMap<MachineDefinition, Chart>();

/**
 * Prepare a definition. Done once for each.
 * @param definition - The definition
 * @returns The chart
 */
export function chartOf(definition: MachineDefinition): Chart {
  const known = charts.get(definition);
  if (known) return known;
  const nodes = new Map(definition.nodes.map(node => [node.id, node]));
  const children = Map.groupBy(definition.nodes, ({ parent }) => parent);
  const leaving = Map.groupBy(definition.transitions, ({ from }) => from);
  const path = (id: string): string[] => {
    const parent = nodes.get(id)?.parent;
    return parent === undefined ? [id] : [...path(parent), id];
  };
  const paths = new Map(definition.nodes.map(({ id }) => [id, path(id)]));
  const chart: Chart = {
    definition,
    node: id => nodes.get(id),
    path: id => paths.get(id) ?? [],
    children: id => children.get(id) ?? [],
    leaving: id => leaving.get(id) ?? [],
  };
  charts.set(definition, chart);
  return chart;
}
