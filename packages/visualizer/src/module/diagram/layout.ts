import type { MachineDefinition, MachineNode } from '@mondarth/visualizer-api';
import type { ElkExtendedEdge, ElkNode, ElkPoint } from 'elkjs/lib/elk.bundled.js';
import ELK from 'elkjs/lib/elk.bundled.js';

import type { Describer } from './describe';
import { describeNode, describeTransition, describeWait } from './describe';

export const FONT_SIZE = 13;
export const LINE_HEIGHT = 18;
const PADDING = 12;
const MAX_CHARACTERS = 46;
const DOT = 18;

export interface PlacedNode {
  id: string;
  type: MachineNode['type'];
  x: number;
  y: number;
  width: number;
  height: number;
  title: string[];
  wait: string[];
  lines: string[];
  /** Whether it encloses other nodes. */
  composite: boolean;
}

export interface PlacedEdge {
  id: string;
  /** The nodes it leads from and to. */
  from: string;
  to: string;
  points: ElkPoint[];
  label?: { x: number; y: number; width: number; height: number; lines: string[] };
}

export interface Layout {
  width: number;
  height: number;
  /** Enclosing nodes come before what they enclose, which is the order to draw them in. */
  nodes: PlacedNode[];
  edges: PlacedEdge[];
}

/** Measures text at `FONT_SIZE`, in pixels. */
export type Measure = (line: string) => number;

const approximately: Measure = line => line.length * FONT_SIZE * 0.55;

/**
 * Break text into lines.
 * @param text - The text
 * @returns The lines, none for empty text
 */
export function wrap(text: string): string[] {
  const lines: string[] = [];
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const last = lines.at(-1);
    if (last !== undefined && last.length + word.length < MAX_CHARACTERS) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/**
 * Lay out a state machine for drawing.
 * @param definition - The machine
 * @param describer - Text and names
 * @param measure - Measures text
 * @returns Where everything goes
 */
export async function layoutMachine(
  definition: MachineDefinition,
  describer: Describer,
  measure: Measure = approximately,
): Promise<Layout> {
  const placed = new Map<string, PlacedNode>();
  const widest = (lines: string[]): number => Math.ceil(Math.max(0, ...lines.map(measure)));

  const toElk = (node: MachineNode): ElkNode => {
    const children = definition.nodes.filter(({ parent: enclosing }) => enclosing === node.id);
    const dot = node.type === 'initial' || node.type === 'final';
    const title = dot ? [] : wrap(describer.text(node.label));
    const wait = wrap(describeWait(node, describer.text) ?? '');
    const lines = describeNode(node, describer).flatMap(wrap);
    const text = [...title, ...wait, ...lines];
    const header = text.length * LINE_HEIGHT + 2 * PADDING;
    const width = dot ? DOT : widest(text) + 2 * PADDING;
    const height = dot ? DOT : header;
    const composite = children.length > 0;
    placed.set(node.id, { id: node.id, type: node.type, x: 0, y: 0, width, height, title, wait, lines, composite });

    return {
      id: node.id,
      width,
      height,
      ...(composite && {
        children: children.map(toElk),
        layoutOptions: {
          'elk.padding': `[top=${header},left=${PADDING},bottom=${PADDING},right=${PADDING}]`,
          'elk.nodeSize.constraints': 'MINIMUM_SIZE',
          'elk.nodeSize.minimum': `(${width}, ${height})`,
        },
      }),
    };
  };

  const labels = new Map(
    definition.transitions.map(transition => [transition.id, wrap(describeTransition(transition, describer))]),
  );
  const graph: ElkNode = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'DOWN',
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': '32',
      'elk.spacing.edgeLabel': '6',
      'elk.layered.spacing.nodeNodeBetweenLayers': '32',
      'elk.json.shapeCoords': 'ROOT',
      'elk.json.edgeCoords': 'ROOT',
    },
    children: definition.nodes.filter(({ parent: enclosing }) => enclosing === undefined).map(toElk),
    edges: definition.transitions.map(({ id, from, to }): ElkExtendedEdge => {
      const lines = labels.get(id) ?? [];
      return {
        id,
        sources: [from],
        targets: [to],
        ...(lines.length > 0 && {
          labels: [{ text: lines.join('\n'), width: widest(lines), height: lines.length * LINE_HEIGHT }],
        }),
      };
    }),
  };

  const result = await new ELK().layout(graph);

  const place = ({ id, x = 0, y = 0, width = 0, height = 0, children = [] }: ElkNode): void => {
    const node = placed.get(id);
    if (node) Object.assign(node, { x, y, width, height });
    children.forEach(place);
  };
  result.children?.forEach(place);

  const ends = new Map(definition.transitions.map(({ id, from, to }) => [id, { from, to }]));
  return {
    width: Math.ceil(result.width ?? 0),
    height: Math.ceil(result.height ?? 0),
    nodes: [...placed.values()],
    edges: (result.edges ?? []).map(({ id, sections = [], labels: [label] = [] }) => ({
      id,
      ...(ends.get(id) ?? { from: '', to: '' }),
      points: sections.flatMap(({ startPoint, bendPoints = [], endPoint }) => [startPoint, ...bendPoints, endPoint]),
      ...(label && {
        label: {
          x: label.x ?? 0,
          y: label.y ?? 0,
          width: label.width ?? 0,
          height: label.height ?? 0,
          lines: labels.get(id) ?? [],
        },
      }),
    })),
  };
}
