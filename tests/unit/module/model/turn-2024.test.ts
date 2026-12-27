import { describe, expect, test } from 'vitest';

import type { MachineDefinition } from '@module/model/definition';
import { turn2024 } from '@module/model/definitions/turn-2024';

const regions = ({ nodes }: MachineDefinition): string[] =>
  nodes.filter(({ type }) => type === 'region').map(({ id }) => id);

const attacksOpened = ({ transitions }: MachineDefinition): unknown =>
  transitions
    .find(({ id }) => id === 'action.attack')
    ?.operations?.flatMap(operation => (operation.do === 'change' ? [operation.value] : []));

describe('turn2024', () => {
  test('everybody can use what their weapons allow', () => {
    expect(regions(turn2024())).toEqual([
      'action',
      'bonus',
      'grant.light',
      'grant.cleave',
      'slot',
      'interaction',
      'movement',
    ]);
    expect(attacksOpened(turn2024())).toEqual([{ value: 1 }]);
  });

  test('a feature adds a region, or changes the number of attacks, and leaves the rest alone', () => {
    const machine = turn2024(new Set(['extra-attack', 'dual-wielder', 'action-surge']));
    expect(regions(machine)).toEqual([
      'action',
      'bonus',
      'grant.light',
      'grant.dual-wielder',
      'grant.cleave',
      'surge',
      'slot',
      'interaction',
      'movement',
    ]);
    expect(attacksOpened(machine)).toEqual([{ value: 2 }]);
  });

  test('Nick is a second way to use the same extra attack, without the Bonus Action', () => {
    const uses = turn2024().transitions.filter(({ to }) => to === 'grant.light.used');
    expect(uses.map(({ id, operations }) => [id, operations?.length])).toEqual([
      ['grant.light.use', 1],
      ['grant.light.use.nick', 0],
    ]);
  });
});
