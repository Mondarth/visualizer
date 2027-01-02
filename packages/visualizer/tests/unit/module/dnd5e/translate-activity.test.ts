import type { MachineDefinition } from '@mondarth/visualizer-api';
import { describe, expect, test } from 'vitest';

import type { Dnd5eActivity } from '@module/dnd5e/types';
import { translateActivity } from '@module/dnd5e/translate-activity';
import { validateDefinitions } from '@module/model/validate';
import { bless, createActivity, createEffect, english, petrifyingGaze } from '../../mocks/dnd5e';

const translate = (activity: Dnd5eActivity): Promise<MachineDefinition[]> =>
  translateActivity(activity, { ruleset: '2024', text: english });

const ends = (machine: MachineDefinition | undefined): (string | undefined)[] | undefined =>
  machine?.transitions.filter(({ to }) => to === 'ended').map(({ trigger }) => trigger?.event);

const damage = [{ formula: '8d6', damageType: 'fire' }];
const effects = [{ getEffect: () => createEffect() }];

describe('translateActivity', () => {
  test.each<[string, Dnd5eActivity]>([
    ['Bless', bless],
    ['Petrifying Gaze', petrifyingGaze],
    ['an attack with an effect', createActivity({ type: 'attack', labels: { damages: damage }, effects })],
    ['healing', createActivity({ type: 'heal', labels: { damages: [{ formula: '2d8', damageType: 'healing' }] } })],
    ['nothing but a use', createActivity()],
    ['a summoning', createActivity({ type: 'summon' })],
  ])('%s is a valid definition that survives being stored', async (_name, activity) => {
    const machines = await translate(activity);
    expect(validateDefinitions(machines)).toEqual([]);
    expect(JSON.parse(JSON.stringify(machines))).toEqual(machines);
  });

  test('Bless: the slot, the wait to apply it, the bonuses, and the end of concentration', async () => {
    const [source, target, blessed, concentration] = await translate(bless);

    expect(source?.nodes.find(({ id }) => id === 'use')?.entry).toEqual([
      { do: 'spend', role: 'source', resource: 'spellSlots', amount: { value: 1 } },
      { do: 'start', machine: 'concentration-2024', bind: { source: 'source' } },
    ]);
    expect(target?.nodes.find(({ waitsFor }) => waitsFor)?.waitsFor).toEqual({ role: 'target', for: 'application' });
    expect(blessed?.nodes.find(({ id }) => id === 'active')?.while).toHaveLength(5);
    expect(ends(blessed)).toEqual(['machine.ended', 'duration.expired', 'effect.removed']);
    expect(concentration?.id).toBe('concentration-2024');
  });

  test('Petrifying Gaze: placing the cone, the save, and what failing it brings', async () => {
    const [source, target, restrained] = await translate(petrifyingGaze);

    expect(source?.nodes.find(({ waitsFor }) => waitsFor)?.waitsFor?.for).toBe('placement');
    expect(target?.nodes.find(({ id }) => id === 'resisting')?.entry).toEqual([
      { do: 'roll', role: 'target', roll: 'save', ability: 'con', dc: { value: 12 } },
    ]);
    expect(target?.transitions.find(({ id }) => id === 'saved')?.to).toBe('done');
    expect(target?.transitions.find(({ id }) => id === 'failed')?.to).toBe('failed.apply');
    expect(restrained?.nodes.find(({ id }) => id === 'active')?.while).toEqual([
      { do: 'change', role: 'target', path: 'statuses', mode: 'add', value: { value: 'restrained' } },
    ]);
    expect(ends(restrained)).toEqual(['duration.expired', 'effect.removed']);
  });

  test('a successful save can halve the damage, and let some effects through', async () => {
    const [, target] = await translate(
      createActivity({
        type: 'save',
        save: { ability: new Set(['dex']), dc: { value: null } },
        damage: { onSave: 'half' },
        labels: { damages: damage },
        effects: [{ onSave: true, getEffect: () => createEffect({ uuid: 'lasting' }) }, ...effects],
      }),
    );
    const taken = (id: string): unknown => target?.transitions.find(found => found.id === id)?.operations;

    expect(taken('failed.apply.damage')).toEqual([
      { do: 'damage', role: 'target', amount: { formula: '8d6' }, type: 'fire' },
    ]);
    expect(taken('saved.apply.damage')).toEqual([
      { do: 'damage', role: 'target', amount: { formula: 'floor((8d6) / 2)' }, type: 'fire' },
    ]);
    expect(taken('failed.apply.effects')).toHaveLength(2);
    expect(taken('saved.apply.effects')).toHaveLength(1);
  });

  test('what dnd5e does only in code is shown as such', async () => {
    const [source, ...others] = await translate(createActivity({ type: 'summon', effects }));
    expect(source?.nodes.find(({ id }) => id === 'resolve')?.entry).toMatchObject([{ do: 'opaque' }]);
    expect(others).toEqual([]);
  });

  test('a change it cannot express is kept, but not interpreted; a missing effect is left out', async () => {
    const custom = createEffect({
      system: {
        changes: [
          { key: 'flags.macro', type: 'custom', value: { run: true } },
          { key: 'system.attributes.ac.bonus', type: 'add', value: '2' },
        ],
      },
    });
    const machines = await translate(
      createActivity({ effects: [{ getEffect: () => custom }, { getEffect: () => null }] }),
    );
    expect(machines).toHaveLength(3);
    expect(machines[2]?.nodes[1]?.while).toMatchObject([
      { do: 'opaque', summary: 'flags.macro: custom {"run":true}' },
      { do: 'change', value: { value: 2 } },
    ]);
  });

  test.each([
    ['no type of area', {}, false],
    ['an empty one', { type: '' }, false],
    ['a cone', { type: 'cone' }, true],
  ])('an area is placed only if there is one: %s', async (_case, template, placed) => {
    const [source] = await translate(createActivity({ target: { prompt: true, template } }));
    expect(source?.nodes.some(({ id }) => id === 'placing')).toBe(placed);
  });

  test('a cost can be an attribute', async () => {
    const [source] = await translate(
      createActivity({
        consumption: { targets: [{ type: 'attribute', target: 'resources.primary', value: '@prof' }] },
      }),
    );
    expect(source?.nodes[1]?.entry).toEqual([
      { do: 'spend', role: 'source', resource: 'resources.primary', amount: { formula: '@prof' } },
    ]);
  });
});
