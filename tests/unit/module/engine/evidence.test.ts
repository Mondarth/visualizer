import { describe, expect, test } from 'vitest';

import type { Surroundings } from '@module/engine/run';
import { activeNodes, advance, correct, startRun } from '@module/engine/run';
import type { Expression, MachineDefinition, Transition } from '@module/model/definition';
import type { Observation, Run } from '@module/model/runtime';
import { validateDefinitions } from '@module/model/validate';
import { createDescriber, describeTransition } from '@module/diagram/describe';
import { english } from '../../mocks/dnd5e';
import { registerVocabulary } from '@module/model/vocabulary';
import { threeActions, threeActionTurn } from '../../mocks/three-actions';

registerVocabulary(threeActions);

/*
 * How a machine works out what it cannot see, in the made-up game: by trying every cause, looking back, and counting.
 */

const is = (event: string, value: string | boolean): Expression => ({
  op: 'compare',
  left: { event },
  is: '=',
  right: { value },
});
const effort = (value: number) => ({ do: 'spend', role: 'self', resource: 'effort', amount: { value } }) as const;
const strike = { event: 'strike', role: 'self' };

/**
 * Create a machine that starts with some efforts, in a state called `ready`.
 * @param efforts - How many. Not counted, if left out
 * @param transitions - What leads on from there
 * @returns The machine
 */
function createMachine(efforts: number | undefined, transitions: Transition[]): MachineDefinition {
  const ends = new Set(transitions.flatMap(({ from, to }) => [from, to]));
  return {
    ...threeActionTurn,
    id: 'machine',
    nodes: [
      { id: 'initial', type: 'initial', label: '' },
      ...[...ends].map(id => ({ id, type: 'state', label: id }) as const),
    ],
    transitions: [
      {
        id: 'begin',
        from: 'initial',
        to: 'ready',
        ...(efforts !== undefined && {
          operations: [
            { do: 'change', role: 'self', path: 'turn.efforts', mode: 'override', value: { value: efforts } },
          ],
        }),
      },
      ...transitions,
    ],
  };
}

const seen = (data: Record<string, unknown> = {}, alternatives?: Observation['alternatives']): Observation => ({
  event: 'strike',
  subject: 'Actor.self',
  targets: [],
  certainty: 'recorded',
  provenance: { origin: 'user', ref: 'test' },
  data,
  ...(alternatives && { alternatives }),
});

/**
 * Let a machine follow what is seen.
 * @param definition - The machine
 * @param observations - What is seen
 * @returns The run, and what the engine worked with
 */
function follow(
  definition: MachineDefinition,
  ...observations: Observation[]
): { run: Run; surroundings: Surroundings } {
  expect(validateDefinitions([definition])).toEqual([]);
  const surroundings = { definitions: [definition] };
  const begun = startRun(definition.id, { self: ['Actor.self'], target: [] }, surroundings);
  return { run: observations.reduce((run, next) => advance(run, next, surroundings), begun), surroundings };
}

const standing = ({ run }: { run: Run }): Record<string, string> =>
  Object.fromEntries(run.instances.flatMap(instance => [...activeNodes(instance)]));

describe('an event that can have several causes', () => {
  const machine = createMachine(1, [
    { id: 'to-quick', from: 'ready', to: 'quick', trigger: strike, guard: is('landed', 'quick'), explains: true },
    {
      id: 'to-heavy',
      from: 'ready',
      to: 'heavy',
      trigger: strike,
      guard: is('landed', 'heavy'),
      operations: [effort(2)],
      explains: true,
    },
    { id: 'to-noted', from: 'ready', to: 'noted', trigger: strike, guard: is('landed', 'other') },
    { id: 'more', from: 'quick', to: 'heavy', trigger: strike, guard: is('landed', 'heavy'), explains: true },
  ]);
  const [quick, heavy, other] = ['quick', 'heavy', 'other'].map(landed => ({ landed }));

  test('is taken to come from whichever fits', () => {
    expect(standing(follow(machine, seen({}, [quick ?? {}, other ?? {}])))).toEqual({ quick: 'certain' });
    // It costs more than there is.
    expect(standing(follow(machine, seen({ landed: null }, [heavy ?? {}])))).toEqual({ ready: 'certain' });
  });

  test('is judged by what is known alone if no cause fits', () => {
    expect(standing(follow(machine, seen(other, [heavy ?? {}])))).toEqual({ noted: 'certain' });
  });

  test('rules out what does not explain a later one', () => {
    const both = createMachine(2, [
      ...machine.transitions.slice(1),
      { id: 'back', from: 'heavy', to: 'heavy', trigger: strike, guard: is('landed', 'nothing') },
    ]);
    const first = seen({}, [quick ?? {}, heavy ?? {}]);
    expect(standing(follow(both, first))).toEqual({ quick: 'possible', heavy: 'possible' });
    expect(standing(follow(both, first, seen(heavy)))).toEqual({ heavy: 'certain' });
  });
});

describe('looking back', () => {
  const recalled = (where: Expression, later?: true): Expression => ({
    op: 'recalled',
    role: 'self',
    path: 'turn.before',
    where,
    ...(later && { later }),
  });
  const other: Expression = { op: 'compare', left: { event: 'landed' }, is: '!=', right: { unlock: 'landed' } };
  const machine = (guard: Expression): MachineDefinition => {
    const definition = createMachine(undefined, [
      { id: 'again', from: 'ready', to: 'done', trigger: strike, guard },
      {
        id: 'remember',
        from: 'ready',
        to: 'ready',
        trigger: strike,
        operations: [{ do: 'remember', role: 'self', path: 'turn.before', properties: ['landed'] }],
      },
      {
        id: 'forget',
        from: 'done',
        to: 'ready',
        trigger: strike,
        operations: [{ do: 'forget', role: 'self', path: 'turn.before' }],
      },
    ]);
    const [begin, ...others] = definition.transitions;
    if (!begin) return definition;
    const forget = { do: 'forget', role: 'self', path: 'turn.before' } as const;
    return { ...definition, transitions: [{ ...begin, operations: [forget] }, ...others] };
  };
  const [one, two] = [seen({ landed: 'one' }), seen({ landed: 'two' })];

  test('finds an earlier event that meets the condition', () => {
    const definition = machine(recalled(other));
    expect(standing(follow(definition, one))).toEqual({ ready: 'certain' });
    expect(standing(follow(definition, one, one))).toEqual({ ready: 'certain' });
    expect(standing(follow(definition, one, one, two))).toEqual({ done: 'certain' });
    // Once forgotten, there is nothing to look back at.
    expect(standing(follow(definition, one, two, one, one))).toEqual({ ready: 'certain' });
  });

  test('does not know what was not seen', () => {
    expect(standing(follow(machine(recalled(other)), one, seen()))).toEqual({ done: 'possible', ready: 'possible' });
  });

  test('can ask about an event to come, whatever the present one is', () => {
    expect(standing(follow(machine(recalled(other, true)), one, one))).toEqual({ done: 'possible', ready: 'possible' });
  });

  test('is put into words, and checked', () => {
    const definition = machine(recalled({ ...other, right: { unlock: 'colour' } }));
    expect(validateDefinitions([definition])).toEqual(['machine: reads unknown property colour']);
    const describer = createDescriber([definition], english);
    expect(definition.transitions.map(transition => describeTransition(transition, describer))).toEqual([
      '/ forget what was remembered',
      "strike [landed != earlier attack's colour]",
      'strike / remember it',
      'strike / forget what was remembered',
    ]);
  });
});

describe('what something else counted', () => {
  const machine = createMachine(3, [
    { id: 'to-light', from: 'ready', to: 'light', trigger: strike, guard: is('landed', true), operations: [effort(1)] },
    { id: 'to-hard', from: 'ready', to: 'hard', trigger: strike, operations: [effort(2)] },
    {
      id: 'to-gone',
      from: 'hard',
      to: 'gone',
      guard: { op: 'compare', left: { role: 'self', path: 'turn.efforts' }, is: '=', right: { value: 0 } },
    },
  ]);

  test('rules out ways that cost less', () => {
    const { run, surroundings } = follow(machine, seen({ landed: undefined }));
    expect(standing({ run })).toEqual({ light: 'possible', hard: 'possible' });
    expect(standing({ run: correct(run, { 'turn.efforts': 1 }, surroundings) })).toEqual({ hard: 'certain' });
    expect(standing({ run: correct(run, {}, surroundings) })).toEqual({ light: 'possible', hard: 'possible' });
  });

  test('is right if nothing seen explains it', () => {
    const { run, surroundings } = follow(machine, seen({ landed: false }));
    expect(standing({ run: correct(run, { 'turn.efforts': 0 }, surroundings) })).toEqual({ gone: 'certain' });
    const unknown = { ...surroundings, definitions: [] };
    expect(correct(run, { 'turn.efforts': 0 }, unknown)).toEqual(run);
  });
});
