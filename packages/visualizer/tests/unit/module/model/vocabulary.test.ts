import type { Observation, Surroundings } from '@mondarth/visualizer-api';
import { activeNodes, budgetIn } from '@mondarth/visualizer-api';
import { beforeAll, describe, expect, test } from 'vitest';

import { createDescriber, describeOperation, describeTransition } from '@module/diagram/describe';
import { advance, startRun } from '@module/engine/run';
import { blocks5e } from '@dnd5e/definitions/sets-5e';
import { activationsFor, budgetEachTurn, budgetFor, dnd5e2024 } from '@dnd5e/definitions/vocabulary-5e';
import { factsAt } from '@module/model/facts';
import { validateDefinitions } from '@module/model/validate';
import { checkVocabulary, registerVocabulary, vocabularyOf } from '@module/model/vocabulary';
import { english } from '../../mocks/dnd5e';
import { threeActions, threeActionTurn } from '../../mocks/three-actions';

describe('the vocabulary of 5e', () => {
  test('contradicts nothing, and has a name for everything', () => {
    expect(checkVocabulary(dnd5e2024)).toEqual([]);
    const { budgets, resources, events, properties, rolls, values } = dnd5e2024;
    const labels = [...budgets, ...resources, ...events, ...properties, ...rolls, ...(values ?? [])].map(
      ({ label }) => label,
    );
    const categories = (dnd5e2024.categories ?? []).flatMap(({ label, inline }) => [label, inline]);
    const all = [...labels, ...categories, ...budgets.map(({ plural }) => plural)];
    expect(all.filter(label => english(label, { role: '', machine: '' }) === label)).toEqual([]);
  });

  test('is the same for both editions', () => {
    expect(vocabularyOf('2014')).toEqual({ ...vocabularyOf('2024'), id: '2014' });
    expect(vocabularyOf('2014')).toBe(blocks5e[1].vocabulary);
    expect(vocabularyOf('1974')).toBeUndefined();
    expect(vocabularyOf(undefined)).toBeUndefined();
  });

  test.each([
    ['action', true, 'action'],
    ['action', false, 'reaction'],
    ['bonus', true, 'bonusAction'],
    ['bonus', false, 'bonusAction'],
    ['reaction', false, 'reaction'],
    ['minute', true, undefined],
    ['legendary', true, undefined],
    [null, true, undefined],
  ])('says what %s costs, in the own turn: %s', (activation, ownTurn, budget) => {
    expect(budgetFor(activation, ownTurn)).toBe(budget);
  });

  test('tells casting for longer apart', () => {
    expect(activationsFor('action')).toEqual(['action']);
    expect(['action', 'minute', 'hour', 'day'].map(budgetEachTurn)).toEqual([undefined, 'action', 'action', 'action']);
  });

  test('finds a budget by its ID and by what counts it', () => {
    expect(budgetIn(dnd5e2024, 'bonusAction')).toBe(budgetIn(dnd5e2024, 'turn.bonusActions'));
    expect(budgetIn(dnd5e2024, 'spellSlots')).toBeUndefined();
    expect(budgetIn(undefined, 'action')).toBeUndefined();
  });
});

describe('another game', () => {
  beforeAll(() => {
    registerVocabulary(threeActions);
  });
  const MERRIC = 'Actor.merric';
  const surroundings: Surroundings = { definitions: [threeActionTurn] };
  const happens = (event: string): Observation => ({
    event,
    subject: MERRIC,
    targets: [],
    certainty: 'recorded',
    provenance: { origin: 'user', ref: 'test' },
    data: { landed: true },
  });

  test('is refused if it contradicts itself', () => {
    const { budgets, activations } = threeActions;
    const broken = { ...threeActions, id: 'broken', budgets: [...budgets, ...budgets] };
    expect(() => {
      registerVocabulary({
        ...broken,
        activations: [...activations, { id: 'slow', paysEachTurn: 'time' }],
        paths: [...(threeActions.paths ?? []), { id: 'system.luck', health: true }],
      });
    }).toThrow(
      'Vocabulary broken: effort is twice in budgets; slow pays with unknown budget time; more than one budget is limited outside combat; damage is taken from more than one path',
    );
    expect(vocabularyOf('broken')).toBeUndefined();
  });

  test('has charts that can be checked against its own words, and not against those of 5e', () => {
    expect(validateDefinitions([threeActionTurn])).toEqual([]);
    expect(validateDefinitions([{ ...threeActionTurn, ruleset: '2024' }])).toEqual([
      'three-action-turn: strike waits for unknown event strike',
      'three-action-turn: spends unknown resource turn.efforts',
      'three-action-turn: unknown roll clash',
      'three-action-turn: reads unknown property landed',
    ]);
    expect(validateDefinitions([{ ...threeActionTurn, ruleset: 'lost' }])).toEqual([
      'three-action-turn: unknown vocabulary lost',
    ]);
  });

  test('runs on the same engine', () => {
    const play = (...events: string[]): string[] => {
      const begun = startRun(threeActionTurn.id, { self: [MERRIC], target: [] }, surroundings);
      const [turn] = events.reduce((run, event) => advance(run, happens(event), surroundings), begun).instances;
      return turn ? [...activeNodes(turn).keys()] : [];
    };
    expect(play()).toEqual(['waiting']);
    expect(play('turn.start', 'strike', 'strike')).toEqual(['acting']);
    expect(play('turn.start', 'strike', 'strike', 'strike')).toEqual(['done']);
    expect(play('turn.start', 'strike', 'strike', 'strike', 'turn.end', 'turn.start')).toEqual(['acting']);
  });

  test('is put into its own words', () => {
    const describer = createDescriber([threeActionTurn], english);
    const strike = threeActionTurn.transitions.find(({ id }) => id === 'strike');
    expect(strike && describeTransition(strike, describer)).toBe(
      'strike [Self: turn.efforts > 0 and landed != never] / spend 1 × effort; turn.strikes + 1; ARMS clash',
    );
    // Whatever nobody has a name for shows as it is.
    const lost = createDescriber([], english);
    expect(describeOperation({ do: 'roll', role: 'self', roll: 'clash' }, lost)).toBe('clash');
  });

  test('tells what matters to a state', () => {
    const { transitions } = threeActionTurn;
    const wound = { do: 'damage', role: 'target', amount: { value: 1 }, type: '' } as const;
    const chart = {
      ...threeActionTurn,
      transitions: [
        ...transitions,
        {
          id: 'hurt',
          from: 'waiting',
          to: 'waiting',
          trigger: { event: 'wounded', role: 'self' },
          operations: [wound],
        },
      ],
    };
    const paths = (state: string): unknown[] =>
      factsAt(chart, state).map(fact => ('path' in fact ? `${fact.role} ${fact.path}` : fact));
    expect(paths('acting')).toEqual([
      'self turn.efforts',
      'target system.guard',
      'self turn.strikes',
      'self system.skills.arms',
    ]);
    expect(paths('waiting')).toEqual([
      'self turn.efforts',
      'self turn.strikes',
      'target system.wounds',
      'self system.wounds',
    ]);
    // A state that nothing leads out of has what matters to those beside it.
    const idle = { id: 'idle', type: 'state', label: 'Idle' } as const;
    const nodes = [...chart.nodes, idle, { ...idle, id: 'hurting', entry: [wound] }];
    expect(factsAt({ ...chart, nodes }, 'idle')).toEqual(expect.arrayContaining(factsAt(chart, 'waiting')));
    // What is done on entry matters too.
    expect(factsAt({ ...chart, nodes }, 'hurting')).toContainEqual({
      about: 'value',
      role: 'target',
      path: 'system.wounds',
    });
    // Nothing is made up about a game that nobody described.
    expect(factsAt({ ...chart, ruleset: 'lost' }, 'waiting')).toHaveLength(2);
  });
});
