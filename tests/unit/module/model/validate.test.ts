import { describe, expect, test } from 'vitest';

import type { MachineDefinition } from '@module/model/definition';
import { concentration2024, holdPerson2024, holdPersonTarget2024 } from '@module/model/definitions/hold-person-2024';
import { reaction2024, turn2024 } from '@module/model/definitions/turn-2024';
import { validateDefinitions } from '@module/model/validate';

const fighter = {
  ...turn2024({ features: new Set(['extra-attack', 'dual-wielder', 'action-surge']) }),
  id: 'turn-2024.fighter',
};
const everything = {
  ...turn2024(undefined, { accessible: new Set(), showInaccessible: true }),
  id: 'turn-2024.everything',
};
const SHIPPED = [
  turn2024(),
  fighter,
  everything,
  reaction2024,
  holdPerson2024,
  holdPersonTarget2024,
  concentration2024,
];

const valid: MachineDefinition = {
  id: 'machine',
  label: 'Machine',
  kind: 'effect',
  ruleset: '2024',
  roles: ['self'],
  provenance: { origin: 'user', ref: 'test' },
  nodes: [
    { id: 'initial', type: 'initial', label: '' },
    { id: 'end', type: 'final', label: 'End' },
  ],
  transitions: [{ id: 'go', from: 'initial', to: 'end' }],
};

describe('validateDefinitions', () => {
  test('accepts the shipped definitions', () => {
    expect(validateDefinitions(SHIPPED)).toEqual([]);
  });

  test('reports a machine defined twice', () => {
    expect(validateDefinitions([valid, valid])).toEqual(['machine: duplicate machine']);
  });

  test('the shipped definitions survive being stored as JSON', () => {
    expect(JSON.parse(JSON.stringify(SHIPPED))).toEqual(SHIPPED);
  });

  test.each<[string, Partial<MachineDefinition>, string]>([
    [
      'a missing node',
      { transitions: [{ id: 'go', from: 'initial', to: 'nowhere' }] },
      'go refers to unknown node nowhere',
    ],
    [
      'no initial node',
      { nodes: [{ id: 'end', type: 'final', label: '' }], transitions: [] },
      'top level has 0 initial nodes',
    ],
    ['a repeated id', { transitions: [{ id: 'end', from: 'initial', to: 'end' }] }, 'duplicate id end'],
    [
      'an unknown role, however deeply nested',
      {
        transitions: [
          {
            id: 'go',
            from: 'initial',
            to: 'end',
            guard: { op: 'not', of: { op: 'hasStatus', role: 'other', status: 'prone' } },
          },
        ],
      },
      'unknown role other',
    ],
    [
      'a machine that does not exist',
      {
        transitions: [
          { id: 'go', from: 'initial', to: 'end', operations: [{ do: 'start', machine: 'lost', bind: {} }] },
        ],
      },
      'starts unknown machine lost',
    ],
    [
      'a role left unbound',
      {
        transitions: [
          { id: 'go', from: 'initial', to: 'end', operations: [{ do: 'start', machine: 'machine', bind: {} }] },
        ],
      },
      'starts machine without binding self',
    ],
    [
      'a state placed directly in a parallel node',
      {
        nodes: [
          ...valid.nodes,
          { id: 'both', type: 'parallel', label: '' },
          { id: 'loose', type: 'state', label: '', parent: 'both' },
        ],
      },
      'loose: regions, and only regions, belong directly in a parallel node',
    ],
    [
      'a parent that does not exist',
      { nodes: [...valid.nodes, { id: 'start', type: 'initial', label: '', parent: 'lost' }] },
      'start has unknown parent lost',
    ],
    [
      'waiting for a machine that does not exist',
      {
        transitions: [{ id: 'go', from: 'initial', to: 'end', trigger: { event: 'machine.ended', machine: 'lost' } }],
      },
      'go waits for unknown machine lost',
    ],
    [
      'a repeated initial node',
      { nodes: [...valid.nodes, { id: 'another', type: 'initial', label: '' }] },
      'top level has 2 initial nodes',
    ],
    [
      'a wait that nothing ends',
      { nodes: [...valid.nodes, { id: 'stuck', type: 'state', label: '', waitsFor: { role: 'self', for: 'roll' } }] },
      'stuck waits, but is not a state that an event leads out of',
    ],
  ])('reports %s', (_name, change, problem) => {
    expect(validateDefinitions([{ ...valid, ...change }])).toEqual([`machine: ${problem}`]);
  });
});
