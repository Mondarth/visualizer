import { describe, expect, test } from 'vitest';

import { readMultiattack } from '@module/dnd5e/read-multiattack';
import type { FollowedTurn } from '@module/live/follow-turn';
import { followTurn } from '@module/live/follow-turn';
import type { TurnState } from '@module/live/turn-state';
import { computeTurnState } from '@module/live/turn-state';
import type { AttackWay } from '@module/model/attribute-attacks';
import { accessibleRegions, conditionalRegions2024, turn2024 } from '@module/model/definitions/turn-2024';
import { UNKNOWN_MULTIATTACK } from '@module/model/multiattack';
import { validateDefinitions } from '@module/model/validate';
import { createAttack, createUse } from '../../mocks/live';
import type { RandomTurn } from '../../mocks/random-turns';
import { randomMultiattacks, randomTurns } from '../../mocks/random-turns';

const REGIONS = ['action', ...conditionalRegions2024.map(({ id }) => id)];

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

const isExplained = ({ uses }: TurnState): boolean => uses.every(({ ways }) => ways === undefined || ways.length > 0);
const isWithinBudget = ({ budgets }: TurnState): boolean =>
  Object.values(budgets).every(({ min, max, of }) => min <= of && max <= of);

/**
 * Tell whether a turn keeps to the rules, as far as the present code can tell.
 * @param input - The turn
 * @returns Whether it does
 */
function isLegal(input: RandomTurn): boolean {
  const { uses, features } = input;
  const times = (is: (use: RandomTurn['uses'][number]) => boolean): number => uses.filter(is).length;
  if (times(({ identifier }) => identifier === 'action-surge') > (features.has('action-surge') ? 1 : 0)) return false;
  if (times(({ spellSlot }) => spellSlot) > 1) return false;
  // A Bonus Action can only be taken in one's own turn, which the present code does not mind.
  if (uses.some(({ activation, turn, combatant }) => activation === 'bonus' && turn.combatant !== combatant))
    return false;
  // Legendary attacks have no explanation, and need none.
  const state = computeTurnState({ ...input, recorded: {}, uses: uses.filter(use => use.activation !== 'legendary') });
  return isExplained(state) && isWithinBudget(state);
}

/**
 * Work out exactly where a turn can stand, with the present code: once for every way in which each attack can have been made. Taken
 * together, as it does by itself, it only gives a range for each part of the turn.
 * @param input - The turn
 * @returns Each possible state
 */
function everyState(input: RandomTurn): TurnState[] {
  const { uses } = computeTurnState(input);
  let inputs: RandomTurn[] = [input];
  for (const [index, { ways }] of uses.entries()) {
    if (!ways) continue;
    const origins = new Set(ways.map(({ grant, modifier }) => modifier ?? grant));
    inputs = inputs.flatMap(turn =>
      [...origins].map(recorded => ({
        ...turn,
        uses: turn.uses.map((use, position) =>
          position === index && use.attack ? { ...use, attack: { ...use.attack, recorded } } : use,
        ),
      })),
    );
  }
  const possible = inputs.filter(turn => isExplained(computeTurnState({ ...turn, uses: attacksWithin(turn) })));
  // Another module's count rules out what would have cost less.
  const fitting = possible.filter(turn => {
    const { budgets } = computeTurnState({ ...turn, recorded: {} });
    return (['action', 'bonusAction', 'reaction'] as const).every(
      budget => budgets[budget].max >= (input.recorded[budget] ?? 0),
    );
  });
  return (fitting.length > 0 ? fitting : possible).map(computeTurnState);
}

const attacksWithin = ({ uses }: RandomTurn): RandomTurn['uses'] =>
  uses.filter(({ activation }) => activation !== 'legendary');

/**
 * Put together what can be the case.
 * @param all - The states of a region in each case
 * @returns What is certain, and what possible
 */
function merge(all: States[]): States {
  const names = new Set(all.flatMap(states => [...states.keys()]));
  return new Map(
    [...names].map(name => [name, all.every(states => states.get(name) === 'certain') ? 'certain' : 'possible']),
  );
}

/**
 * Tell what was done in a turn.
 * @param input - The turn
 * @returns A line that says all that decides where it stands
 */
function inShort(input: RandomTurn): string {
  const { uses, ...others } = input;
  const lists = (_key: string, value: unknown): unknown =>
    value instanceof Set ? [...(value as Set<unknown>)] : value;
  const seen = uses.map(({ kind, activation, identifier, spellSlot, attack: made }) => {
    if (!made) return [kind, identifier || activation, ...(spellSlot ? ['with a slot'] : [])].join(' ');
    const { weapon, target, hit, critical, activation: as } = made.data;
    return `${String(weapon)} at ${String(target)} ${JSON.stringify({ hit, critical, as, activation, by: made.recorded })}`;
  });
  return `${seen.join('; ')} | ${JSON.stringify(others, lists)}`;
}

/** Where the engine is meant to differ, and why. */
const INTENDED: Record<string, (region: string, engine: States, present: States, input: RandomTurn) => boolean> = {
  // An extra attack that may be allowed may also not be. The present code only shows the one.
  'shows the alternative': (region, engine, present) =>
    region.startsWith('grant.') &&
    present.get('available') === 'possible' &&
    engine.get('available') === 'possible' &&
    inWords(new Map([...engine].filter(([name]) => name !== 'unavailable'))) ===
      inWords(new Map([...present].filter(([name]) => name !== 'unavailable'))),
  // Of somebody who cannot act, the present code does not say that something may be spent already.
  'tells what may be spent': (_region, engine, present, { incapacitated }) =>
    incapacitated === true &&
    inWords(present) === 'unavailable' &&
    [...engine.keys()].sort().join() === 'spent,unavailable',
  // What another module counted rules out one of two ways to make the same extra attack, with Nick or without.
  'goes by what was counted': (_region, engine, present, { recorded }) =>
    recorded.bonusAction !== undefined && [...engine.keys()].every(name => present.has(name)),
  // An Attack action is finished before a second one is taken with Action Surge, so there is more to know for sure.
  'finishes an Attack action first': (_region, engine, present, { uses }) =>
    uses.some(({ identifier }) => identifier === 'action-surge') && [...engine.keys()].every(name => present.has(name)),
  // A second Attack action allows the extra attacks that come with one again, to somebody who can act.
  'allows it again': (region, engine, present, { uses }) =>
    ['grant.light', 'grant.dual-wielder'].includes(region) &&
    uses.some(({ identifier }) => identifier === 'action-surge') &&
    present.has('spent') &&
    (engine.has('available') || engine.has('unavailable')),
};

/**
 * Compare the two ways of working out turns.
 * @param inputs - The turns
 * @returns How often they agree or differ as intended, and every other difference
 */
function compare(inputs: readonly RandomTurn[]): { counts: Record<string, number>; faults: string[] } {
  const counts: Record<string, number> = {};
  const count = (what: string): void => void (counts[what] = (counts[what] ?? 0) + 1);
  const faults: string[] = [];
  for (const input of inputs) {
    const engine = followTurn(input);
    const states = everyState(input);
    const told = (what: string): string => `${what} | ${inShort(input)}`;
    // In somebody else's turn the chart of the turn does not run, so it has no Cleave to explain a second attack with.
    const lacking = engine.unexplained.filter(id =>
      input.uses.some(use => use.id === id && use.turn.combatant === use.combatant),
    );
    if (lacking.length > 0) faults.push(told(`unexplained ${lacking.join()}`));
    const compareRegion = (region: string, ours: States, theirs: States): void => {
      if (inWords(ours) === inWords(theirs)) {
        count('same');
        return;
      }
      const reason = Object.keys(INTENDED).find(name => INTENDED[name]?.(region, ours, theirs, input));
      if (reason) count(reason);
      else faults.push(told(`${region}: ${inWords(theirs)} -> ${inWords(ours)}`));
    };
    if (input.current) {
      for (const region of REGIONS) {
        const theirs = merge(states.map(({ active }) => statesIn(active, region)));
        compareRegion(region, statesIn(engine.active, region), theirs);
      }
    } else expect([...engine.active]).toEqual([['waiting', 'certain']]);
    const reactions = merge(states.map(({ reaction }) => statesIn(reaction, 'reaction')));
    compareRegion('reaction', statesIn(engine.reaction, 'reaction'), reactions);
  }
  return { counts, faults };
}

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

describe('the engine beside the present code', () => {
  test('comes to the same for every turn within the rules, but where that is intended', () => {
    const { counts, faults } = compare(randomTurns(500, 11).filter(isLegal));
    expect(faults).toEqual([]);
    expect(counts['same']).toBeGreaterThan(1000);
  });

  const named = (ways: readonly AttackWay[] = []): string[] =>
    ways.map(({ grant, modifier, verified }) => [grant, modifier, verified].join(' ')).sort();

  test('finds the same origins for each attack', () => {
    for (const input of randomTurns(400, 3).filter(isLegal)) {
      const { ways } = followTurn(input);
      for (const use of computeTurnState(input).uses) {
        // Of a Reaction the chart of the turn knows nothing more, such as that Cleave can follow.
        if (use.kind !== 'attack' || use.activation === 'legendary' || !use.ownTurn) continue;
        expect([inShort(input), use.id, named(ways.get(use.id))]).toEqual([inShort(input), use.id, named(use.ways)]);
      }
    }
  });

  test('comes to the same for a Multiattack', () => {
    const legal = randomMultiattacks(500, 4).filter(
      turn => isLegal(turn) && turn.current && !turn.uses.some(({ identifier }) => identifier === 'action-surge'),
    );
    expect(legal.length).toBeGreaterThan(150);
    for (const input of legal) {
      const [present, engine] = [computeTurnState(input), followTurn(input)];
      const told = inShort(input);
      const mayBeOrdinary = [...engine.ways.values()].some(
        ways => ways.length > 1 && ways.some(({ grant }) => grant === 'multiattack'),
      );
      // It is certain to be a Multiattack, even while there are several ways to have carried it out.
      const states = ({ active }: Pick<TurnState, 'active'>): string =>
        inWords(statesIn(active, 'action')).replace('multiattack?', 'multiattack').split(' ').sort().join(' ');
      expect([told, engine.unexplained]).toEqual([told, []]);
      // The only attack so far may be an ordinary one, which the present code does not consider where the number is not known.
      if (mayBeOrdinary) expect(engine.active.has('action.spent')).toBe(true);
      else expect([told, states(engine)]).toEqual([told, states(present)]);
      expect([told, engine.attacksLeft]).toEqual([told, present.attacksLeft]);
    }
  });

  test('of a turn that breaks the rules, always shows something, and what does not fit', () => {
    for (const input of randomTurns(200, 5)) {
      const { active, unexplained } = followTurn(input);
      if (!input.current) continue;
      for (const region of REGIONS) expect(statesIn(active, region).size).toBeGreaterThan(0);
      const attacks = computeTurnState({ ...input, uses: attacksWithin(input) });
      if (!isExplained(attacks)) expect(unexplained).not.toEqual([]);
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
  const follow = (multiattack: RandomTurn['multiattack'], ...uses: RandomTurn['uses']): FollowedTurn =>
    followTurn({ uses, features: new Set(), recorded: {}, current: true, multiattack, now: opener.turn });
  const grants = ({ ways }: FollowedTurn, id: string): string[] => (ways.get(id) ?? []).map(({ grant }) => grant);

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
