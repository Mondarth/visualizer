import { describe, expect, test } from 'vitest';

import { createDescriber, describeExpression, describeNode, describeTransition } from '@module/diagram/describe';
import { layoutMachine, wrap } from '@module/diagram/layout';
import { translateActivity } from '@module/dnd5e/translate-activity';
import type { Expression } from '@module/model/definition';
import { concentration2024, holdPerson2024, holdPersonTarget2024 } from '@module/model/definitions/hold-person-2024';
import { reaction2024, reactionChart, turn2024 } from '@module/model/definitions/turn-2024';
import { bless, english, petrifyingGaze } from '../../mocks/dnd5e';

const fighter = turn2024({ features: new Set(['extra-attack', 'dual-wielder', 'action-surge', 'polearm-master']) });
const translated = await Promise.all(
  [bless, petrifyingGaze].map(activity => translateActivity(activity, { ruleset: '2024', text: english })),
);
const all = [fighter, reaction2024, holdPerson2024, holdPersonTarget2024, concentration2024, ...translated.flat()].map(
  (machine, index) => [`${index}: ${machine.label}`, machine] as const,
);
const describer = createDescriber(
  all.map(([, machine]) => machine),
  english,
);

describe('descriptions', () => {
  test.each(all)('%s needs no text that is missing', (_name, machine) => {
    const described = [
      ...machine.nodes.flatMap(node => [english(node.label), ...describeNode(node, describer)]),
      ...machine.transitions.map(transition => describeTransition(transition, describer)),
    ];
    expect(described.filter(line => line.includes('MONDARTH-VISUALIZER'))).toEqual([]);
  });

  test('a transition reads as trigger, guard and operations', () => {
    const kept = concentration2024.transitions.find(({ id }) => id === 'broken');
    expect(kept && describeTransition(kept, describer)).toBe('save rolled [not saved]');
    const surge = fighter.transitions.find(({ id }) => id === 'surge.spend');
    expect(surge && describeTransition(surge, describer)).toBe(
      'Self uses an activity [feature = action-surge] / Actions + 1',
    );
  });

  test.each<[Expression, string]>([
    [
      {
        op: 'all',
        of: [
          { op: 'any', of: [{ op: 'hasStatus', role: 'self', status: 'prone' }] },
          { op: 'compare', left: { unlock: 'hit' }, is: '=', right: { value: true } },
        ],
      },
      "(Self: prone) and earlier attack's hit",
    ],
    [{ op: 'compare', left: { value: true }, is: '=', right: { role: 'self', path: 'x' } }, 'yes = Self: x'],
    [{ op: 'opaque', summary: 'A macro', provenance: { origin: 'cat', ref: '' } }, 'A macro'],
  ])('%j', (expression, description) => {
    expect(describeExpression(expression, describer)).toBe(description);
  });
});

describe('layoutMachine', () => {
  test('wraps text between words', () => {
    expect(wrap('')).toEqual([]);
    expect(wrap(`${'word '.repeat(12)}end`)).toHaveLength(2);
  });

  test.each(all)('%s: everything is placed, and encloses what belongs in it', async (_name, machine) => {
    const { nodes, edges, width, height } = await layoutMachine(machine, describer);
    const placed = new Map(nodes.map(node => [node.id, node]));

    expect(nodes).toHaveLength(machine.nodes.length);
    expect(edges.map(({ id }) => id).sort()).toEqual(machine.transitions.map(({ id }) => id).sort());
    for (const { points, label } of edges) {
      expect(points.length).toBeGreaterThan(1);
      for (const { x, y } of [...points, ...(label ? [label] : [])]) {
        expect(x >= 0 && x <= width && y >= 0 && y <= height).toBe(true);
      }
    }
    for (const { id, parent: enclosing } of machine.nodes) {
      const node = placed.get(id);
      const outer = placed.get(enclosing ?? '');
      if (!node || !outer) continue;
      expect(node.x).toBeGreaterThanOrEqual(outer.x);
      expect(node.y).toBeGreaterThan(outer.y);
      expect(node.x + node.width).toBeLessThanOrEqual(outer.x + outer.width);
      expect(node.y + node.height).toBeLessThanOrEqual(outer.y + outer.height);
    }
  });
});

test('what is counted goes by its name, not by where it is kept', () => {
  const definition = reactionChart(2);
  const names = createDescriber([definition], english);
  const labels = definition.transitions.map(transition => describeTransition(transition, names));
  expect(labels).toContain('[Self: Reactions > 0]');
  expect(labels).toContain("Self's turn starts / Reactions = 2");
  expect(labels.join(' ')).not.toContain('turn.');
});
