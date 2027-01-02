import type { Observation } from '@mondarth/visualizer-api';
import { activeNodes } from '@mondarth/visualizer-api';
import { describe, expect, test } from 'vitest';

import { houseRules5e } from '@dnd5e/definitions/house-rules-5e';
import { readMultiattack } from '@dnd5e/read-multiattack';
import { advance, startRun } from '@module/engine/run';
import { followTurn } from '@dnd5e/follow-turn';
import type { TurnState } from '@dnd5e/turn-state';
import {
  accessibleRegions,
  conditionalRegions,
  followedReaction2024,
  reaction2024,
  reactionChart,
  turn2024,
} from '@dnd5e/definitions/turn-2024';
import { UNKNOWN_MULTIATTACK } from '@dnd5e/multiattack';
import { validateDefinitions } from '@module/model/validate';
import { english } from '@mocks/dnd5e';
import { createAttack, createUse } from '@mocks/live';
import type { RandomTurn } from '@mocks/random-turns';
import { randomMultiattacks, randomTurns } from '@mocks/random-turns';

const REGIONS = ['action', ...conditionalRegions().map(({ id }) => id)];

/** The states of a region that can be active, by name. */
type States = Map<string, 'certain' | 'possible'>;

const statesIn = (active: ReadonlyMap<string, 'certain' | 'possible'>, region: string): States =>
  new Map(
    [...active]
      .filter(([id]) => (region === 'reaction' ? true : id.startsWith(`${region}.`)))
      .map(([id, certainty]) => [region === 'reaction' ? id : id.slice(region.length + 1), certainty]),
  );
const inWords = (states: States): string =>
  [...states]
    .map(([name, certainty]) => (certainty === 'certain' ? name : `${name}?`))
    .sort()
    .join(' ');

const attack = (id: string, data: Record<string, unknown> = {}): RandomTurn['uses'][number] =>
  createAttack({ id }, data);
const SURGE = createUse({ id: 'surge', activation: null, identifier: 'action-surge' });
const turnOf = (uses: RandomTurn['uses'], more: Partial<RandomTurn> = {}): RandomTurn => ({
  uses,
  features: new Set(['extra-attack', 'action-surge']),
  recorded: {},
  current: true,
  ...more,
});

describe('any turn, within the rules or not', () => {
  const turns = [...randomTurns(250, 5), ...randomMultiattacks(150, 4)];

  // In parts, as all of them in one test can take longer than it may while much else is running.
  test.each([0, 1, 2, 3])('shows something in each part, that is in the chart which is drawn (%i)', part => {
    for (const input of turns.filter((_turn, index) => index % 4 === part)) {
      const { features, capabilities, multiattack: plan } = input;
      const { active, accessible, incapacitated, slot, multiattackEngaged: engaged } = followTurn(input);
      const shown = {
        accessible,
        incapacitated,
        cannotCast: slot === 'unavailable' || slot === 'possible',
        showInaccessible: true,
        multiattack: plan && { plan, engaged, text: english },
      };
      const drawn = new Set(turn2024({ features, capabilities }, shown).nodes.map(({ id }) => id));
      expect([...active.keys()].filter(id => !drawn.has(id))).toEqual([]);
      if (input.current) for (const region of REGIONS) expect(statesIn(active, region).size).toBeGreaterThan(0);
      else expect([...active]).toEqual([['waiting', 'certain']]);
    }
  });

  test('has a use for every attack, or says that it has none', () => {
    for (const input of turns) {
      const { uses, unexplained, budgets } = followTurn(input);
      const attacks = uses.filter(({ kind, activation }) => kind === 'attack' && activation !== 'legendary');
      expect(attacks.filter(({ ways }) => ways?.length === 0).map(({ id }) => id)).toEqual(
        attacks.filter(({ id }) => unexplained.includes(id)).map(({ id }) => id),
      );
      for (const { min, max } of Object.values(budgets)) expect(min).toBeLessThanOrEqual(max);
    }
  });
});

describe('a turn followed by the engine', () => {
  const statesOf = (input: RandomTurn, region: string): string => inWords(statesIn(followTurn(input).active, region));

  test('leaves the later of two things unexplained that cannot both be', () => {
    const input = turnOf([createUse({ id: 'dash' }), createUse({ id: 'dodge' })]);
    expect(followTurn(input).unexplained).toEqual(['dodge']);
    expect(statesOf(input, 'action')).toBe('spent');
  });

  test('knows only the turn being taken, but the Reaction always', () => {
    const elsewhere = { turn: { round: 1, combatant: 'bear' } };
    const { active, reaction } = followTurn(
      turnOf([createUse({ id: 'dash' }), createAttack({ id: 'opportunity', ...elsewhere })], { current: false }),
    );
    expect([...active.keys()]).toEqual(['waiting']);
    expect([...reaction.keys()]).toEqual(['spent']);
  });

  describe('with Action Surge', () => {
    test('has a second action, also between the attacks of the first', () => {
      const uses = [attack('first'), SURGE, createUse({ id: 'dash' })];
      expect(statesOf(turnOf(uses), 'action')).toBe('attacking');
      expect(statesOf(turnOf([...uses, attack('second')]), 'action')).toBe('spent');
      expect(statesOf(turnOf([attack('first'), attack('second'), SURGE]), 'action')).toBe('available');
    });

    test('has had it all along if it was only clicked afterwards', () => {
      const late = turnOf([createUse({ id: 'dash' }), createUse({ id: 'dodge' }), SURGE]);
      expect(followTurn(late).unexplained).toEqual([]);
      expect(statesOf(late, 'action')).toBe('spent');
      // It does not explain everything.
      const more = turnOf([...late.uses, createUse({ id: 'hide' })]);
      expect(followTurn(more).unexplained).toHaveLength(1);
    });
  });

  test('is corrected by what another module counted', () => {
    expect(statesOf(turnOf([], { recorded: { action: 1 } }), 'action')).toBe('spent');
    // Of two ways to see the second attack, only one takes a Bonus Action.
    const light = { properties: ['lgt'], mastery: 'vex' };
    const uses = [attack('one', { ...light, weapon: 'sword' }), attack('two', { ...light, weapon: 'axe' })];
    expect(statesOf(turnOf(uses), 'bonus')).toBe('available? spent?');
    expect(statesOf(turnOf(uses, { recorded: { bonusAction: 1 } }), 'bonus')).toBe('spent');
    expect(statesOf(turnOf(uses, { recorded: { bonusAction: 1 } }), 'action')).toBe('attacking');
  });
});

describe('a Multiattack followed by the engine', () => {
  const ITEMS = ['Rend', 'Tail', 'Sleep Breath'].map(name => ({ id: name, name }));
  const planOf = (text: string): NonNullable<RandomTurn['multiattack']> => readMultiattack(text, ITEMS);
  const bear = planOf('The bear makes two Rend attacks.');
  const dragon = planOf('The dragon makes three Rend attacks. It can replace two attacks with a use of Sleep Breath.');
  const opener = createUse({ id: 'multi', identifier: 'multiattack' });
  const rend = (id: string, kind: 'attack' | 'begun' = 'attack'): RandomTurn['uses'][number] =>
    createAttack({ id, kind, activity: { item: 'Actor.bear.Item.Rend', id: 'attack' } }, { mastery: null });
  const breath = createUse({ id: 'breath', activity: { item: 'Actor.bear.Item.Sleep Breath', id: 'use' } });
  const follow = (multiattack: RandomTurn['multiattack'], ...uses: RandomTurn['uses']): TurnState =>
    followTurn({ uses, features: new Set(), recorded: {}, current: true, multiattack, now: opener.turn });
  const grants = ({ uses }: TurnState, id: string): string[] =>
    (uses.find(use => use.id === id)?.ways ?? []).map(({ grant }) => grant);

  test('is a chart without anything unknown in it', () => {
    const accessible = accessibleRegions({ features: new Set() });
    for (const multiattack of [bear, dragon, UNKNOWN_MULTIATTACK]) {
      const followed = { casting: { costs: new Set(['action'] as const) }, multiattack };
      expect(validateDefinitions([turn2024({ features: new Set() }, { accessible, followed })])).toEqual([]);
    }
    const surge = { features: new Set(['action-surge', 'dual-wielder']) };
    const shown = { accessible: accessibleRegions(surge), followed: { casting: { costs: new Set<never>() } } };
    expect(validateDefinitions([turn2024(surge, shown)])).toEqual([]);
  });

  test('is counted, attack by attack', () => {
    expect(follow(bear, opener).attacksLeft).toEqual({ min: 2, max: 2 });
    const half = follow(bear, opener, rend('1'));
    expect(half.active.get('action.multiattack.0.0.left-1')).toBe('certain');
    expect(grants(half, '1')).toEqual(['multiattack']);
    const more = follow(bear, opener, rend('1'), rend('2'), rend('3'));
    expect(more.active.get('action.spent')).toBe('certain');
    expect([more.unexplained, grants(more, '3')]).toEqual([['3'], []]);
  });

  test('may be an ordinary attack, for as long as only one is made', () => {
    const one = follow(bear, rend('1'));
    expect(grants(one, '1')).toEqual(['multiattack', 'attack-action']);
    expect([one.attacksLeft, one.multiattackEngaged]).toEqual([{ min: 0, max: 1 }, true]);
    expect(grants(follow(bear, rend('1'), rend('2')), '1')).toEqual(['multiattack']);
  });

  test('is still to come after an attack for a Bonus Action', () => {
    const bite = { ...rend('bite'), activation: 'bonus' };
    const turn = follow(bear, bite, rend('1'), rend('2'));
    expect([grants(turn, '1'), grants(turn, '2')]).toEqual([['multiattack'], ['multiattack']]);
    expect(turn.unexplained).toEqual(['bite']);
  });

  test('can have attacks replaced, as often as there are enough left', () => {
    const replaced = follow(dragon, opener, breath);
    expect([replaced.attacksLeft, grants(replaced, 'breath')]).toEqual([{ min: 1, max: 1 }, ['multiattack']]);
    expect(follow(dragon, opener, rend('1'), rend('2'), breath).unexplained).toEqual(['breath']);
    // By itself it is an action of its own.
    const alone = follow(dragon, breath);
    expect([alone.active.get('action.spent'), alone.multiattackEngaged]).toEqual(['certain', false]);
  });

  test('is carried out at the count that was left', () => {
    const hostOf = (...uses: RandomTurn['uses']): unknown => {
      const { latest } = follow(bear, ...uses);
      return latest && [latest.use.id, latest.host, latest.certainty];
    };
    expect(hostOf(opener)).toBeUndefined();
    expect(hostOf(opener, rend('1'))).toEqual(['1', 'action.multiattack.0.0.left-2', 'certain']);
    expect(hostOf(opener, rend('1'), rend('2', 'begun'))).toEqual(['2', 'action.multiattack.0.0.left-1', 'certain']);
    expect(hostOf(rend('1', 'begun'))).toEqual(['1', 'action.multiattack.0.0.left-2', 'possible']);
    expect(follow(bear, rend('1', 'begun')).multiattackEngaged).toBe(true);
    // One that is not part of it.
    expect(hostOf(opener, createUse({ id: 'bite', activation: 'bonus' }))).toEqual([
      'bite',
      'bonus.underway',
      'certain',
    ]);
  });
});

describe('with two Reactions each round', () => {
  const elsewhere = { round: 1, combatant: 'bear' };
  const react = (id: string): RandomTurn['uses'][number] => createUse({ id, activation: 'reaction', turn: elsewhere });
  const follow = (uses: RandomTurn['uses'], more: Partial<Parameters<typeof followTurn>[0]> = {}): TurnState =>
    followTurn({ ...turnOf(uses, { current: false, features: new Set() }), amounts: { reaction: 2 }, ...more });
  const standing = ({ reaction, budgets, unexplained }: TurnState): unknown => [
    inWords(statesIn(reaction, 'reaction')),
    budgets.reaction,
    unexplained,
  ];

  test('the first leaves another one, and the third is one too many', () => {
    expect(standing(follow([]))).toEqual(['available', { min: 0, max: 0, of: 2 }, []]);
    expect(standing(follow([react('one')]))).toEqual(['available', { min: 1, max: 1, of: 2 }, []]);
    expect(standing(follow([react('one'), react('two')]))).toEqual(['spent', { min: 2, max: 2, of: 2 }, []]);
    expect(standing(follow([react('one'), react('two'), react('three')]))).toEqual([
      'spent',
      { min: 3, max: 3, of: 2 },
      ['three'],
    ]);
  });

  test('what another module knows to be spent counts towards both', () => {
    expect(standing(follow([], { recorded: { reaction: 1 } }))).toEqual(['available', { min: 1, max: 1, of: 2 }, []]);
    expect(standing(follow([], { recorded: { reaction: 2 } }))).toEqual(['spent', { min: 2, max: 2, of: 2 }, []]);
  });

  test('a second attack may be the other Reaction or a Cleave, and says so', () => {
    const at = (id: string, target: string): RandomTurn['uses'][number] => ({
      ...attack(id, { target }),
      turn: elsewhere,
    });
    const namesOf = ({ uses }: TurnState): unknown => uses.map(({ ways }) => ways?.map(({ grant }) => grant));
    const two = follow([at('one', 'a'), at('two', 'b')]);
    expect(namesOf(two)).toEqual([['reaction'], ['reaction', 'cleave']]);
    expect(standing(two)).toEqual(['available? spent?', { min: 1, max: 2, of: 2 }, []]);
    // Against the same target it cannot be a Cleave.
    expect(standing(follow([at('one', 'a'), at('two', 'a')]))).toEqual(['spent', { min: 2, max: 2, of: 2 }, []]);

    const three = follow([at('one', 'a'), at('two', 'b'), at('three', 'a')]);
    expect(namesOf(three)).toEqual([['reaction'], ['reaction', 'cleave'], ['reaction', 'cleave']]);
    expect(standing(three)).toEqual(['spent', { min: 2, max: 2, of: 2 }, []]);
    const four = follow([at('one', 'a'), at('two', 'b'), at('three', 'a'), at('four', 'b')]);
    expect(namesOf(four)).toEqual([['reaction'], ['cleave'], ['reaction'], ['cleave']]);
    expect(four.unexplained).toEqual([]);
  });

  test('its chart is whole, and gives both back when the turn starts', () => {
    for (const incapacitated of [false, true]) {
      expect(validateDefinitions([reactionChart(2, incapacitated)])).toEqual([]);
      expect(validateDefinitions([followedReaction2024(incapacitated, new Set(), 2)])).toEqual([]);
    }
    const chart = reactionChart(2);
    const surroundings = { definitions: [chart], hasStatus: () => false, read: () => undefined };
    const happens = (event: string, data = {}): Observation => ({
      event,
      subject: 'merric',
      targets: [],
      certainty: 'inferred',
      provenance: { origin: 'dnd5e', ref: '' },
      data,
    });
    const reaction = happens('activity.use', { activation: 'reaction' });
    const play = (...events: Observation[]): string[] => {
      const begun = startRun(chart.id, { self: ['merric'] }, surroundings);
      const { instances } = events.reduce((run, event) => advance(run, event, surroundings), begun);
      return instances.flatMap(instance => [...activeNodes(instance).keys()]);
    };
    const start = happens('turn.start');
    expect(play(reaction)).toEqual(['available']);
    expect(play(reaction, reaction)).toEqual(['spent']);
    expect(play(reaction, start, reaction)).toEqual(['available']);
    expect(play(reaction, start, reaction, reaction)).toEqual(['spent']);
    expect(play(reaction, reaction, start, reaction)).toEqual(['available']);
  });

  test('one Reaction keeps the chart of the game system', () => {
    expect(reactionChart()).toBe(reaction2024);
  });
});

describe('moving away from enemies', () => {
  const [once] = houseRules5e.filter(({ id }) => id === 'disengage-once');
  const sets = once ? [once] : [];
  const standing = (input: Partial<RandomTurn>): string =>
    inWords(statesIn(followTurn(turnOf([], input)).active, 'leaving'));

  test.each([
    ['provokes', [], 'provoking', 'provoking'],
    ['still does after a move', ['reach.left'], 'provoking', 'provoking'],
    ['does not after Disengage', ['disengage'], 'disengaged', 'disengaged'],
    ['does again after the first move, by change set', ['disengage', 'reach.left'], 'disengaged', 'provoking'],
    ['does not after another Disengage', ['disengage', 'reach.left', 'disengage'], 'disengaged', 'disengaged'],
  ] as const)('%s', (_name, events, usual, changed) => {
    expect(standing({ events })).toBe(usual);
    expect(standing({ events, sets })).toBe(changed);
  });

  test('is of no account in the turn of another', () => {
    expect(standing({ events: ['disengage'], current: false })).toBe('');
  });
});
