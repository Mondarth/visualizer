import { beforeEach, describe, expect, test } from 'vitest';

import { longActionsOf } from '@module/dnd5e/long-action';
import type { Dnd5eActivity } from '@module/dnd5e/types';
import { translateActivity } from '@module/dnd5e/translate-activity';
import { createDescriber, describeNode, describeTransition } from '@module/diagram/describe';
import { validateDefinitions } from '@module/model/validate';
import { bless, createActivity, english, identify } from '../../mocks/dnd5e';
import { installFoundryMocks } from '../../mocks/foundry';

let config: ReturnType<typeof installFoundryMocks>['config'];
beforeEach(() => {
  ({ config } = installFoundryMocks());
});

const lasting = (type: string | null, value?: number | null): ReturnType<typeof createActivity> =>
  createActivity({ activation: { type, ...(value !== undefined && { value }) } });

describe('how many turns an activity takes', () => {
  test.each([
    ['minute', 1, 10],
    ['minute', 10, 100],
    ['minute', null, 10],
    ['minute', undefined, 10],
    ['hour', 1, 600],
    ['day', 1, 14_400],
  ])('%s, %s', (type, value, turns) => {
    expect(longActionsOf(lasting(type, value)).usual).toEqual({ turns, budget: 'action', concentrates: false });
  });

  test.each(['action', 'bonus', 'reaction', 'legendary', '', null])('one for “%s”', type => {
    expect(longActionsOf(lasting(type, 1)).usual).toBeUndefined();
  });

  test("goes by the game's own round, rounding up", () => {
    config.time.roundTime = 25;
    expect(longActionsOf(lasting('minute', 1)).usual?.turns).toBe(3);
    config.time.roundTime = 60;
    expect(longActionsOf(lasting('minute', 1)).usual).toBeUndefined();
    config.time.roundTime = 0;
    expect(longActionsOf(lasting('minute', 1)).usual).toBeUndefined();
  });

  test.each([
    ['action', 1, undefined, 101],
    ['minute', 1, 10, 110],
    ['hour', 1, 600, 700],
  ])('ten minutes longer as a ritual: %s', (type, value, usual, ritual) => {
    const { usual: slow, ritual: slower } = longActionsOf({ ...identify, activation: { type, value } });
    expect([slow?.turns, slower?.turns]).toEqual([usual, ritual]);
  });

  test('needs Concentration of its own only for a spell without any', () => {
    expect(longActionsOf(identify).usual?.concentrates).toBe(true);
    const own = { ...bless, isSpell: true, activation: { type: 'minute', value: 1 } };
    expect(longActionsOf(own).usual?.concentrates).toBe(false);
  });
});

test('is part of the charts, in words', async () => {
  const machines = await translateActivity(identify, {
    ruleset: '2024',
    text: english,
    long: longActionsOf(identify),
  });
  expect(validateDefinitions(machines)).toEqual([]);
  const [source] = machines;
  expect(source?.nodes.map(({ id }) => id)).toEqual(['initial', 'offer', 'use', 'ritual', 'done']);
  const spends = (id: string): boolean =>
    JSON.stringify(source?.nodes.find(known => known.id === id)).includes('spellSlots');
  expect([spends('use'), spends('ritual')]).toEqual([true, false]);
  expect(machines.map(({ id }) => id)).toEqual([
    identify.uuid,
    'long-action',
    'long-action-ritual',
    'concentration-2024',
  ]);
  const describer = createDescriber(machines, english);
  const [, long] = machines;
  const inWords = (id: string): string =>
    describeTransition(long?.transitions.find(known => known.id === id) ?? expect.fail(), describer);
  expect(inWords('begin')).toBe('/ turns still needed = 10');
  expect(inWords('completed')).toBe('[Source: turns still needed <= 0]');
  expect(inWords('abandoned')).toBe('Source uses an activity [cost = action]');
  expect(describeNode(long?.nodes.find(({ id }) => id === 'acting') ?? expect.fail(), describer)).toHaveLength(2);
});

test('offers no choice where there is none', async () => {
  const nodes = async (activity: Dnd5eActivity): Promise<string[]> => {
    const machines = await translateActivity(activity, {
      ruleset: '2024',
      text: english,
      long: longActionsOf(activity),
    });
    expect(validateDefinitions(machines)).toEqual([]);
    return [...(machines[0]?.nodes ?? []), ...machines.slice(1)].map(({ id }) => id);
  };
  const { item } = identify;
  const only = { ...identify, item: { ...item, system: { ...item?.system, method: 'ritual' } } } as Dnd5eActivity;
  expect(await nodes(only)).toEqual(['initial', 'ritual', 'done', 'long-action-ritual', 'concentration-2024']);
  const never = { ...identify, item: { ...item, system: {} } } as Dnd5eActivity;
  expect(await nodes(never)).toEqual(['initial', 'use', 'done', 'long-action', 'concentration-2024']);
});

test('waits for the last of its turns before anything is spent, if it is made to', async () => {
  const machines = await translateActivity(identify, {
    ruleset: '2024',
    text: english,
    long: longActionsOf(identify),
    held: true,
  });
  expect(validateDefinitions(machines)).toEqual([]);
  const [source] = machines;
  const describer = createDescriber(machines, english);
  const path = (source?.transitions ?? []).map(({ from, to }) => `${from} → ${to}`);
  expect(path).toEqual(
    expect.arrayContaining([
      'initial → offer',
      'offer → use.casting',
      'use.casting → use.ready',
      'use.casting → failed',
      'use.ready → use',
      'offer → ritual.casting',
    ]),
  );
  const completed = source?.transitions.find(({ id }) => id === 'use.completed') ?? expect.fail();
  expect(describeTransition(completed, describer)).toBe('“Source: action of several turns” ends [it is = complete]');
});
