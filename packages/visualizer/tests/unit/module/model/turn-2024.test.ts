import type { MachineDefinition } from '@mondarth/visualizer-api';
import { describe, expect, test } from 'vitest';

import { accessibleRegions, turn2024 } from '@module/dnd5e/definitions/turn-2024';
import type { Capability } from '@module/dnd5e/definitions/vocabulary-5e';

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
      'leaving',
    ]);
    expect(attacksOpened(turn2024())).toEqual([{ value: 1 }]);
  });

  test('a feature adds a region, or changes the number of attacks, and leaves the rest alone', () => {
    const machine = turn2024({ features: new Set(['extra-attack', 'dual-wielder', 'action-surge']) });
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
      'leaving',
    ]);
    expect(attacksOpened(machine)).toEqual([{ value: 2 }]);
  });

  test('Nick is a second way to use the same extra attack, without the Bonus Action', () => {
    const uses = turn2024().transitions.filter(({ to }) => to === 'grant.light.spent');
    expect(uses.map(({ id, operations }) => [id, operations?.length])).toEqual([
      ['grant.light.use', 1],
      ['grant.light.use.nick', 0],
    ]);
  });

  test('leaves out what the actor cannot use, or shows it as unavailable', () => {
    const abilities = { features: new Set<string>(), capabilities: new Set<Capability>() };
    expect(regions(turn2024(abilities))).toEqual(['action', 'interaction', 'movement', 'leaving']);
    const whole = turn2024(abilities, { accessible: accessibleRegions(abilities), showInaccessible: true });
    expect(regions(whole)).toEqual(
      expect.arrayContaining(['bonus', 'grant.cleave', 'grant.polearm-master', 'surge', 'slot']),
    );
    expect(whole.nodes.filter(({ parent }) => parent === 'slot').map(({ id }) => id)).toEqual([
      'slot.initial',
      'slot.unavailable',
    ]);
  });

  test('an extra attack that costs a Bonus Action is a use for one', () => {
    const capabilities = new Set<Capability>(['light-weapons']);
    expect([...accessibleRegions({ features: new Set(), capabilities })]).toEqual(['bonus', 'grant.light']);
    const { transitions } = turn2024({ features: new Set(), capabilities });
    expect(transitions.filter(({ to }) => to === 'grant.light.spent').map(({ id }) => id)).toEqual(['grant.light.use']);
  });
});
