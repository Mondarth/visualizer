import { describe, expect, test } from 'vitest';

import { createDescriber } from '@module/diagram/describe';
import { layoutMachine } from '@module/diagram/layout';
import { activityStanding } from '@module/dnd5e/activity-standing';
import { translateActivity } from '@module/dnd5e/translate-activity';
import { activeNodes, advance, startRun } from '@module/engine/run';
import type { ActiveNodes } from '@module/model/compose';
import { NESTED, nestedId, nestMachines, occupy, onlyRegion, regionOf, withoutRegions } from '@module/model/compose';
import type { MachineDefinition, Wait } from '@module/model/definition';
import { hostWithin, multiattackChart } from '@module/model/definitions/multiattack';
import { turn2024 } from '@module/model/definitions/turn-2024';
import type { Observation } from '@module/model/runtime';
import { validateDefinitions } from '@module/model/validate';
import { bless, createActivity, english, petrifyingGaze } from '../../mocks/dnd5e';

const turn = turn2024();
const host = 'action.underway';
const translate = (activity: typeof bless): Promise<MachineDefinition[]> =>
  translateActivity(activity, { ruleset: '2024', text: english });
const nest = async (activity = bless): Promise<MachineDefinition> =>
  nestMachines(turn, { host, label: 'Bless', machines: await translate(activity) });

/**
 * Check that everything a machine refers to is in it, once.
 * @param definition - The machine
 */
function expectWhole(definition: MachineDefinition): void {
  const { nodes, transitions } = definition;
  const ids = nodes.map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
  expect(nodes.flatMap(({ parent: enclosing }) => enclosing ?? []).filter(id => !ids.includes(id))).toEqual([]);
  expect(transitions.flatMap(({ from, to }) => [from, to]).filter(id => !ids.includes(id))).toEqual([]);
}

describe('nesting', () => {
  test('puts every machine of an activity inside the state it runs in', async () => {
    const nested = await nest();
    expectWhole(nested);
    const layout = await layoutMachine(nested, createDescriber([nested], english));
    const placed = (id: string) => layout.nodes.find(node => node.id === id) ?? expect.fail(id);
    const [outer, inner] = [placed(host), placed(NESTED)];
    expect(inner.x).toBeGreaterThan(outer.x);
    expect(inner.x + inner.width).toBeLessThan(outer.x + outer.width);
    expect(inner.y + inner.height).toBeLessThan(outer.y + outer.height);
  });

  test('leaves the machine as it is if there is nothing to nest', () => {
    expect(nestMachines(turn, { host, label: '', machines: [] })).toBe(turn);
  });

  test('a region can be shown by itself, with what is nested in it', async () => {
    const region = regionOf(turn, host) ?? expect.fail();
    expect(region.id).toBe('action');
    const only = onlyRegion(await nest(), region);
    expectWhole(only);
    const ids = only.nodes.map(({ id }) => id);
    expect(ids).toEqual(expect.arrayContaining(['action.available', host, NESTED]));
    expect(ids.filter(id => /^(bonus|acting|waiting|slot)/.test(id))).toEqual([]);
    expect(regionOf(turn, 'acting')).toBeUndefined();
  });

  test('what runs in a state takes the place of whatever else its region was in', () => {
    const active: ActiveNodes = new Map([
      ['acting', 'certain'],
      ['action.spent', 'certain'],
      ['bonus.available', 'certain'],
    ]);
    expect([...occupy(turn, active, host, 'possible')]).toEqual([
      ['acting', 'certain'],
      ['bonus.available', 'certain'],
      [host, 'possible'],
    ]);
  });
});

test('regions can be left out, with all that is in them', () => {
  const whole = turn2024();
  expect(withoutRegions(whole, ['gone'])).toBe(whole);
  const rest = withoutRegions(whole, ['action', 'movement']);
  expectWhole(rest);
  expect(rest.nodes.some(({ id }) => /^(action|movement)/.test(id))).toBe(false);
  expect(rest.nodes.some(({ id }) => id === 'interaction.available')).toBe(true);
});

describe('a Multiattack', () => {
  const plan = {
    routines: [
      {
        pools: [{ count: 2, items: [{ name: 'Rend', ids: ['rend'] }] }],
        replacements: [{ items: [{ name: 'Sleep Breath', ids: ['breath'] }], cost: 2, times: 1 }],
      },
      { pools: [{ items: [{ name: 'Bite', ids: ['bite'] }], optional: true }, { count: 1 }], replacements: [] },
    ],
  };
  const machine = turn2024(undefined, { accessible: new Set(), multiattack: { plan, engaged: true, text: english } });
  const first = 'action.multiattack.0.0.left-2';

  test('does not show what goes on in it before it is engaged, only how it begins', () => {
    const before = turn2024(undefined, { accessible: new Set(), multiattack: { plan, engaged: false, text: english } });
    expectWhole(before);
    expect(before.nodes.filter(({ parent }) => parent === 'action.attacking')).toEqual([]);
    expect(before.transitions.find(({ id }) => id === 'action.multiattack-begin')?.to).toBe('action.attacking');
  });

  test('an attack held after it shows in the Attack action instead', () => {
    const after = turn2024(undefined, { accessible: new Set(), multiattack: { plan, engaged: false, text: english } });
    expect(hostWithin(machine, first)).toBe(first);
    expect(hostWithin(after, first)).toBe('action.attacking');
    expect(hostWithin(after, 'reaction.available')).toBe('reaction.available');
  });

  test('is a chart of its own too, with the same in it as in the turn', () => {
    const own = multiattackChart(plan, english);
    expectWhole(own);
    const single = { routines: plan.routines.slice(0, 1) };
    expect(validateDefinitions([own])).toEqual([]);
    expect(validateDefinitions([multiattackChart(single, english)])).toEqual([]);
    const inside = ({ nodes }: MachineDefinition): string[] =>
      nodes.map(({ id }) => id).filter(id => id.startsWith('action.multiattack'));
    expect(inside(own)).toEqual(inside(machine));
  });

  test('can be followed on its own chart', () => {
    const two = multiattackChart({ routines: [{ pools: [{ count: 2 }], replacements: [] }] }, english);
    const surroundings = { definitions: [two], hasStatus: () => false, read: () => 1 };
    const happens = (event: string, identifier = ''): Observation => ({
      event,
      subject: 'bear',
      targets: [],
      certainty: 'inferred',
      provenance: { origin: 'dnd5e', ref: '' },
      data: { identifier },
    });
    const play = (...observations: Observation[]): string[] => {
      const begun = startRun(two.id, { self: ['bear'] }, surroundings);
      const { instances } = observations.reduce((run, seen) => advance(run, seen, surroundings), begun);
      return instances.flatMap(instance => [...activeNodes(instance).keys()]);
    };
    const multiattack = happens('activity.use', 'multiattack');
    const rend = happens('activity.use', 'rend');
    expect(play()).toEqual(['available']);
    expect(play(multiattack, rend)).toContain('action.multiattack.0.0.left-1');
    expect(play(multiattack, rend, rend, rend)).toContain('action.multiattack.0.0.spent');
    expect(play(multiattack, rend, happens('turn.end'))).toEqual(['over']);
  });

  test('counts down inside the Attack action, by as much as each use costs', async () => {
    expectWhole(machine);
    expect(regionOf(machine, first)?.id).toBe('action');
    const from = machine.transitions.filter(({ from: start }) => start === first);
    expect(from.map(({ to }) => to)).toEqual(['action.multiattack.0.0.left-1', 'action.multiattack.0.0.spent']);
    const names = machine.nodes.map(({ label }) => label);
    expect(names).toEqual(expect.arrayContaining(['Option 1', '2 left', 'Bite (optional)', 'Any attack']));
    await expect(layoutMachine(machine, createDescriber([machine], english))).resolves.toBeDefined();
  });

  test('an attack under way makes the states around it active, and leaves other pools alone', () => {
    const active: ActiveNodes = new Map([
      ['acting', 'certain'],
      ['action.spent', 'certain'],
      ['action.multiattack.1.0.open', 'certain'],
      ['action.multiattack.1.1.spent', 'certain'],
    ]);
    expect([...occupy(machine, active, 'action.multiattack.1.1.left-1', 'certain').keys()]).toEqual([
      'acting',
      'action.multiattack.1.0.open',
      'action.attacking',
      'action.multiattack',
      'action.multiattack.1',
      'action.multiattack.1.1.left-1',
    ]);
  });
});

describe('where an activity stands', () => {
  const attack = createActivity({
    type: 'attack',
    uuid: 'Item.axe.Activity.attack',
    attack: { type: { value: 'melee' } },
    labels: { damages: [{ formula: '1d10', damageType: 'slashing' }] },
  });
  const cases: [string, typeof bless, Wait | undefined, string][] = [
    ['an attack to be rolled', attack, { role: 'source', for: 'roll' }, 'attacking'],
    ['damage to be rolled', attack, { role: 'source', for: 'damage' }, 'hit.apply'],
    ['a save to be rolled', petrifyingGaze, { role: 'target', for: 'roll' }, 'resisting'],
    ['an area to be placed', petrifyingGaze, { role: 'source', for: 'placement' }, 'placing'],
    ['effects to be applied', bless, { role: 'target', for: 'application' }, 'apply'],
    ['nothing left', bless, undefined, 'done'],
  ];
  test.each(cases)('%s', async (_case, activity, wait, step) => {
    const machines = await translate(activity);
    const { active, focus: shown } = activityStanding(machines, wait);
    expect(shown?.split('/').at(-1)).toBe(step);
    const nodes = nestMachines(turn, { host, label: '', machines }).nodes.map(({ id }) => id);
    expect([...active.keys()].filter(id => !nodes.includes(id))).toEqual([]);
  });

  test('concentration lasts while the activity goes on', async () => {
    const machines = await translate(bless);
    const concentration = machines.find(({ id }) => id.includes('concentration')) ?? expect.fail();
    const { active } = activityStanding(machines, { role: 'target', for: 'application' });
    expect(active.get(nestedId(concentration.id, 'concentrating'))).toBe('certain');
  });

  test('there is nothing to stand in without machines', () => {
    expect(activityStanding([], undefined)).toEqual({ active: new Map() });
  });
});
