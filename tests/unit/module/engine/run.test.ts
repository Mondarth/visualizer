import { describe, expect, test } from 'vitest';

import { translateActivity } from '@module/dnd5e/translate-activity';
import type { Surroundings } from '@module/engine/run';
import { activeNodes, advance, endOf, startRun, waitsOf } from '@module/engine/run';
import type { MachineDefinition, MachineNode, Transition } from '@module/model/definition';
import type { DomainEvent } from '@module/model/definitions/vocabulary-5e';
import { concentration2024, holdPerson2024, holdPersonTarget2024 } from '@module/model/definitions/hold-person-2024';
import { attackGrants2024, grantModifiers2024 } from '@module/model/definitions/attack-grants-2024';
import { turn2024 } from '@module/model/definitions/turn-2024';
import type { Observation, Run } from '@module/model/runtime';
import { bless, createActivity, english } from '../../mocks/dnd5e';

const MERRIC = 'Actor.merric';
const BEAR = 'Actor.bear';
const WOLF = 'Actor.wolf';

const happens = (event: DomainEvent, subject: string, data: Record<string, unknown> = {}): Observation => ({
  event,
  subject,
  targets: [],
  certainty: 'recorded',
  provenance: { origin: 'dnd5e', ref: `ChatMessage.${event}` },
  data,
});

/**
 * Let a run follow several events.
 * @param run - The run
 * @param surroundings - What the engine works with
 * @param observations - The events
 * @returns The run after them
 */
const follow = (run: Run, surroundings: Surroundings, ...observations: Observation[]): Run =>
  observations.reduce((before, observation) => advance(before, observation, surroundings), run);

/**
 * Tell where the machines of a run stand.
 * @param run - The run
 * @returns The innermost states of each, with a `?` for those that are only possible
 */
const standing = (run: Run): Record<string, string[]> =>
  Object.fromEntries(
    run.instances.map(instance => [
      `${instance.definition} ${Object.values(instance.participants).at(-1)?.join() ?? ''}`,
      [...activeNodes(instance)].map(([id, activity]) => (activity === 'certain' ? id : `${id}?`)),
    ]),
  );

/**
 * Make a machine of one actor.
 * @param nodes - Its nodes, besides where it begins
 * @param transitions - Its transitions, from `initial`
 * @returns The definition
 */
const machine = (nodes: Partial<MachineNode>[], transitions: Omit<Transition, 'id'>[]): MachineDefinition => ({
  id: 'machine',
  label: 'Machine',
  kind: 'activity',
  ruleset: '2024',
  roles: ['self'],
  provenance: { origin: 'user', ref: 'test' },
  nodes: [
    { id: 'initial', type: 'initial', label: '' },
    ...nodes.map(node => ({ type: 'state', label: '', ...node }) as MachineNode),
  ],
  transitions: transitions.map(transition => ({ id: `${transition.from}-${transition.to}`, ...transition })),
});

const start = (definition: MachineDefinition, surroundings: Partial<Surroundings> = {}): [Run, Surroundings] => {
  const all = { definitions: [definition], ...surroundings };
  return [startRun(definition.id, { self: [MERRIC] }, all), all];
};

describe('an attack', () => {
  const activity = createActivity({
    uuid: 'attack',
    type: 'attack',
    labels: { damages: [{ formula: '1d10', damageType: 'slashing' }] },
  });
  const begun = async (): Promise<[Run, Surroundings]> => {
    const definitions = await translateActivity(activity, { ruleset: '2024', text: english });
    return [startRun('attack', { source: [MERRIC], target: [BEAR] }, { definitions }), { definitions }];
  };

  test('waits for its roll, then for its damage to be applied, and ends', async () => {
    const [run, surroundings] = await begun();
    expect(standing(run)).toEqual({ 'attack Actor.bear': ['done'], 'attack.target Actor.bear': ['attacking'] });
    expect(waitsOf(run, surroundings.definitions)).toMatchObject([
      { role: 'source', for: 'roll', participants: [MERRIC], certain: true },
    ]);

    const hit = follow(run, surroundings, happens('roll.attack', MERRIC, { hit: true }));
    expect(waitsOf(hit, surroundings.definitions)).toMatchObject([
      { role: 'target', for: 'application', participants: [BEAR] },
    ]);

    const over = follow(hit, surroundings, happens('damage.taken', BEAR));
    expect(waitsOf(over, surroundings.definitions)).toEqual([]);
    expect(over.instances[1]?.trace).toEqual([
      { transition: 'begin', certain: true },
      { transition: 'hit', certain: true, event: 'roll.attack', ref: 'ChatMessage.roll.attack' },
      { transition: 'hit.apply.damage', certain: true, event: 'damage.taken', ref: 'ChatMessage.damage.taken' },
    ]);
  });

  test('that misses is over', async () => {
    const [run, surroundings] = await begun();
    const missed = follow(run, surroundings, happens('roll.attack', MERRIC, { hit: false }));

    expect(standing(missed)['attack.target Actor.bear']).toEqual(['done']);
  });

  test('has surely been rolled, even if nobody knows whether it hit', async () => {
    const [run, surroundings] = await begun();
    const rolled = follow(run, surroundings, happens('roll.attack', MERRIC));
    expect(standing(rolled)['attack.target Actor.bear']).toEqual(['hit.apply?', 'done?']);
    expect(waitsOf(rolled, surroundings.definitions)).toMatchObject([{ for: 'application', certain: false }]);

    // Both ways lead to the same end.
    const over = follow(rolled, surroundings, happens('damage.taken', BEAR));
    expect(standing(over)['attack.target Actor.bear']).toEqual(['done']);
  });

  test('is not touched by what others do, nor by what concerns another activity', async () => {
    const [run, surroundings] = await begun();

    expect(advance(run, happens('roll.attack', WOLF, { hit: true }), surroundings)).toBe(run);
    expect(
      advance(run, happens('roll.attack', MERRIC, { hit: true }), { ...surroundings, concerns: () => false }),
    ).toBe(run);
  });
});

describe('Hold Person', () => {
  const surroundings = {
    definitions: [holdPerson2024, holdPersonTarget2024, concentration2024],
    hasStatus: () => false,
  };
  const cast = (): Run => startRun(holdPerson2024.id, { source: [MERRIC], target: [BEAR, WOLF] }, surroundings);
  const failed = { success: false };
  const [bear, wolf] = [BEAR, WOLF].map(target => `${holdPersonTarget2024.id} ${target}`) as [string, string];

  test('starts a machine for each target, and Concentration', () => {
    expect(standing(cast())).toEqual({
      [`${holdPerson2024.id} ${BEAR},${WOLF}`]: ['done'],
      [`${concentration2024.id} ${MERRIC}`]: ['active', 'concentrating'],
      [bear]: ['resisting'],
      [wolf]: ['resisting'],
    });
  });

  test('holds whoever fails, until a save at the end of its turn succeeds', () => {
    const held = follow(
      cast(),
      surroundings,
      happens('roll.save', BEAR, failed),
      happens('roll.save', WOLF, { success: true }),
      happens('turn.end', BEAR),
    );
    expect(standing(held)).toMatchObject({ [bear]: ['held', 'struggling'], [wolf]: ['free'] });

    const again = follow(held, surroundings, happens('roll.save', BEAR, failed));
    expect(standing(again)[bear]).toEqual(['held', 'paralyzed']);

    const free = follow(again, surroundings, happens('turn.end', BEAR), happens('roll.save', BEAR, { success: true }));
    expect(standing(free)[bear]).toEqual(['free']);
  });

  test('lets go as Concentration ends, even in the middle of a save', () => {
    const run = follow(
      cast(),
      surroundings,
      happens('roll.save', BEAR, failed),
      happens('turn.end', BEAR),
      happens('damage.taken', MERRIC),
      happens('roll.save', MERRIC, failed),
    );

    expect(standing(run)[bear]).toEqual(['free']);
    expect(run.instances.find(({ definition }) => definition === holdPersonTarget2024.id)?.trace.at(-1)).toEqual({
      transition: 'released',
      certain: true,
      event: 'machine.ended',
    });
  });

  test('may have let go, if nobody knows whether Concentration was kept', () => {
    const run = follow(
      cast(),
      surroundings,
      happens('roll.save', BEAR, failed),
      happens('damage.taken', MERRIC),
      happens('roll.save', MERRIC),
    );

    expect(standing(run)).toMatchObject({
      [`${concentration2024.id} ${MERRIC}`]: ['active?', 'concentrating?', 'ended?'],
      [bear]: ['free?', 'held?', 'paralyzed?'],
    });
    // Surely ended now, it surely let go.
    expect(standing(follow(run, surroundings, happens('duration.expired', MERRIC)))[bear]).toEqual(['free']);
  });

  test('asks the actor for its conditions', () => {
    const incapacitated = { ...surroundings, hasStatus: (actor: string) => actor === MERRIC };
    const run = follow(cast(), incapacitated, happens('status.gained', MERRIC));

    expect(standing(run)[`${concentration2024.id} ${MERRIC}`]).toEqual(['ended']);
  });
});

test('an effect lasts as long as the Concentration on it', async () => {
  const definitions = await translateActivity(bless, { ruleset: '2024', text: english });
  const run = startRun(bless.uuid, { source: [MERRIC], target: [BEAR] }, { definitions });
  const effect = `Item.bless.ActiveEffect.blessed ${BEAR}`;
  expect(standing(run)).not.toHaveProperty(effect);

  const blessed = follow(run, { definitions }, happens('effect.applied', BEAR));
  expect(standing(blessed)[effect]).toEqual(['active']);

  const over = follow(blessed, { definitions }, happens('concentration.start', MERRIC));
  expect(standing(over)[effect]).toEqual(['ended']);
});

describe('a turn', () => {
  const turn = turn2024({ features: new Set(['extra-attack', 'action-surge']) });
  const surroundings = { hasStatus: () => false };
  const attack = happens('roll.attack', MERRIC, { grant: 'attack-action', mastery: null, activation: 'action' });
  const surge = happens('activity.use', MERRIC, { identifier: 'action-surge', activation: null, cost: null });
  const only = (run: Run, region: string): string[] =>
    Object.values(standing(run))
      .flat()
      .filter(id => id.startsWith(`${region}.`));

  test('opens every region, and counts the attacks of an Action', () => {
    const [waiting, all] = start(turn, surroundings);
    const acting = follow(waiting, all, happens('turn.start', MERRIC));
    expect(['action', 'surge', 'movement'].flatMap(region => only(acting, region))).toEqual([
      'action.available',
      'surge.available',
      'movement.remaining',
    ]);

    const once = follow(acting, all, attack);
    expect(only(once, 'action')).toEqual(['action.attacking']);
    expect(once.instances[0]?.possible[0]?.values).toMatchObject({ 'self.turn.actions': 0, 'self.turn.attacks': 1 });

    const twice = follow(once, all, attack);
    expect(only(twice, 'action')).toEqual(['action.spent']);
    expect(only(follow(twice, all, surge), 'action')).toEqual(['action.available']);
    expect(standing(follow(twice, all, happens('turn.end', MERRIC)))).toEqual({ [`turn-2024 ${MERRIC}`]: ['waiting'] });
  });

  test('keeps both ways, where it is not known what an attack was made with', () => {
    const [waiting, all] = start(turn, surroundings);
    const run = follow(waiting, all, happens('turn.start', MERRIC), happens('roll.attack', MERRIC));

    expect(only(run, 'action')).toEqual(['action.attacking?', 'action.available?']);
  });

  test('stays quick where next to nothing is known, and calls nothing certain that it left out', () => {
    const everything = [...attackGrants2024, ...grantModifiers2024].flatMap(({ feature }) => feature ?? []);
    const [waiting, all] = start(turn2024({ features: new Set(everything) }), surroundings);
    const attacks = Array.from({ length: 4 }, () => happens('roll.attack', MERRIC));
    const began = performance.now();
    const run = follow(waiting, all, happens('turn.start', MERRIC), ...attacks);

    // Generous, as other tests run at the same time.
    expect(performance.now() - began).toBeLessThan(2000);
    expect(run.instances[0]).toMatchObject({ incomplete: true });
    expect(run.instances[0]?.possible.length).toBeLessThanOrEqual(64);
    expect(new Set(activeNodes(run.instances[0] as never).values())).toEqual(new Set(['possible']));
  });

  test('bars what cannot be done, for as long as that is so', () => {
    const barred = turn2024({ features: new Set() }, { accessible: new Set(), incapacitated: true });
    const [waiting, all] = start(barred, { hasStatus: () => true });
    const stunned = follow(waiting, all, happens('turn.start', MERRIC));
    expect(only(stunned, 'action')).toEqual(['action.unavailable']);

    // Nothing has to be waited for: it follows the condition at the next event, whatever that is.
    const recovered = follow(stunned, { ...all, hasStatus: () => false }, happens('status.gained', BEAR));
    expect(only(recovered, 'action')).toEqual(['action.available']);
  });
});

describe('any machine', () => {
  const use = { event: 'activity.use', role: 'self' } as const;

  test('tries an inner state before what encloses it', () => {
    const [run, all] = start(
      machine(
        [
          { id: 'outer' },
          { id: 'outer.initial', type: 'initial', parent: 'outer' },
          { id: 'one', parent: 'outer' },
          { id: 'two', parent: 'outer' },
          { id: 'out', type: 'final' },
        ],
        [
          { from: 'initial', to: 'outer' },
          { from: 'outer', to: 'out', trigger: use },
          { from: 'outer.initial', to: 'one' },
          { from: 'one', to: 'two', trigger: use },
        ],
      ),
    );
    expect(standing(follow(run, all, happens('activity.use', MERRIC)))['machine Actor.merric']).toEqual([
      'outer',
      'two',
    ]);
    const out = follow(run, all, happens('activity.use', MERRIC), happens('activity.use', MERRIC));
    expect(standing(out)['machine Actor.merric']).toEqual(['out']);
    expect(endOf(out.instances[0] as never, all.definitions[0] as never)).toBe('certain');
  });

  test('leaves regions once all of them are done, and can be led into one of them', () => {
    const region = (id: string): Partial<MachineNode>[] => [
      { id, type: 'region', parent: 'both' },
      { id: `${id}.initial`, type: 'initial', parent: id },
      { id: `${id}.busy`, parent: id },
      { id: `${id}.over`, type: 'final', parent: id },
    ];
    const [run, all] = start(
      machine(
        [{ id: 'both', type: 'parallel' }, ...region('a'), ...region('b'), { id: 'out', type: 'final' }],
        [
          { from: 'initial', to: 'a.busy' },
          { from: 'a.initial', to: 'a.busy' },
          { from: 'b.initial', to: 'b.busy' },
          { from: 'a.busy', to: 'a.over', trigger: use },
          { from: 'b.busy', to: 'b.over', trigger: { event: 'movement' } },
          { from: 'both', to: 'out' },
        ],
      ),
    );
    expect(standing(run)['machine Actor.merric']).toEqual(['both', 'a', 'a.busy', 'b', 'b.busy']);
    const half = follow(run, all, happens('activity.use', MERRIC));
    expect(standing(half)['machine Actor.merric']).toEqual(['both', 'a', 'a.over', 'b', 'b.busy']);
    expect(standing(follow(half, all, happens('movement', BEAR)))['machine Actor.merric']).toEqual(['out']);
  });

  test('keeps count of its own values, and says so once it cannot', () => {
    const change = (mode: 'add' | 'multiply' | 'upgrade' | 'downgrade', value: number) =>
      ({ do: 'change', role: 'self', path: 'turn.count', mode, value: { value } }) as const;
    const [run, all] = start(
      machine(
        [
          {
            id: 'counting',
            entry: [
              { do: 'change', role: 'self', path: 'turn.count', mode: 'override', value: { value: 2 } },
              { do: 'change', role: 'self', path: 'system.count', mode: 'override', value: { value: 2 } },
            ],
            exit: [change('add', 3), change('multiply', 2), change('upgrade', 12), change('downgrade', 11)],
          },
          { id: 'after' },
          { id: 'lost', entry: [{ do: 'spend', role: 'self', resource: 'turn.count', amount: { formula: '1d4' } }] },
        ],
        [
          { from: 'initial', to: 'counting' },
          { from: 'counting', to: 'after', trigger: use },
          { from: 'after', to: 'lost', trigger: use },
        ],
      ),
    );
    const values = (now: Run): unknown => now.instances[0]?.possible[0]?.values;
    expect(values(run)).toEqual({ 'self.turn.count': 2 });
    const after = follow(run, all, happens('activity.use', MERRIC));
    expect(values(after)).toEqual({ 'self.turn.count': 11 });
    expect(values(follow(after, all, happens('activity.use', MERRIC)))).toEqual({ 'self.turn.count': null });
  });

  test('reads its actor, but not several at once', () => {
    const guarded = machine(
      [{ id: 'hurt' }, { id: 'well' }],
      [
        {
          from: 'initial',
          to: 'hurt',
          guard: { op: 'compare', left: { role: 'self', path: 'hp' }, is: '<', right: { value: 5 } },
        },
        { from: 'initial', to: 'well' },
      ],
    );
    const all = { definitions: [guarded], read: () => 3, hasStatus: () => true };

    expect(standing(startRun('machine', { self: [MERRIC] }, all))['machine Actor.merric']).toEqual(['hurt']);
    expect(Object.values(standing(startRun('machine', { self: [MERRIC, BEAR] }, all)))).toEqual([['hurt?', 'well?']]);
  });

  test('stops if it only goes round in circles, and says that something is missing', () => {
    const circle = machine(
      [{ id: 'a' }, { id: 'b' }],
      [
        { from: 'initial', to: 'a' },
        { from: 'a', to: 'b' },
        { from: 'b', to: 'a' },
      ],
    );
    const endless = machine(
      [
        {
          id: 'a',
          entry: [{ do: 'change', role: 'self', path: 'turn.count', mode: 'add', value: { value: 1 } }],
        },
      ],
      [
        {
          from: 'initial',
          to: 'a',
          operations: [{ do: 'change', role: 'self', path: 'turn.count', mode: 'override', value: { value: 0 } }],
        },
        { from: 'a', to: 'a' },
      ],
    );

    expect(start(circle)[0].instances[0]).toMatchObject({ incomplete: true });
    // The same, only once an event leads into it.
    const [first, ...others] = circle.transitions;
    const waiting = { ...circle, transitions: [{ ...first, trigger: use } as Transition, ...others] };
    const [run, all] = start(waiting);
    expect(follow(run, all, happens('activity.use', MERRIC)).instances[0]).toMatchObject({ incomplete: true });
    expect(start(endless)[0].instances[0]).toMatchObject({ incomplete: true });
  });

  test('does not start what is not there', () => {
    expect(startRun('missing', {}, { definitions: [] })).toEqual({ instances: [] });
  });
});
