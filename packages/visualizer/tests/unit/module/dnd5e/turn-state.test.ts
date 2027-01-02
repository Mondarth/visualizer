import type { RecordedUse } from '@mondarth/visualizer-api';
import { describe, expect, test } from 'vitest';

import type { TurnInput, TurnState } from '@module/dnd5e/turn-state';
import { followTurn } from '@module/dnd5e/follow-turn';
import { readMultiattack } from '@module/dnd5e/read-multiattack';
import type { MultiattackPlan } from '@module/dnd5e/multiattack';
import { UNKNOWN_MULTIATTACK } from '@module/dnd5e/multiattack';
import { english } from '../../mocks/dnd5e';
import type { Capability } from '@module/dnd5e/definitions/vocabulary-5e';
import type { Budget } from '@module/dnd5e/definitions/vocabulary-5e';
import { reaction2024, turn2024 } from '@module/dnd5e/definitions/turn-2024';
import { createAttack, createUse } from '../../mocks/live';

const stateOf = (uses: TurnInput['uses'], features: string[] = [], input: Partial<TurnInput> = {}): TurnState => {
  const state = followTurn({ uses, features: new Set(features), recorded: {}, current: true, ...input });
  // Whatever is active has to be in the diagram.
  const { accessible, incapacitated } = state;
  const cannotCast = state.slot === 'unavailable' || state.slot === 'possible';
  const shown = { accessible, incapacitated, cannotCast, showInaccessible: true };
  const multiattack = input.multiattack && {
    plan: input.multiattack,
    engaged: state.multiattackEngaged,
    text: english,
  };
  const nodes = new Set(turn2024({ features: new Set(features) }, { ...shown, multiattack }).nodes.map(({ id }) => id));
  expect([...state.active.keys()].filter(id => !nodes.has(id))).toEqual([]);
  return state;
};
const spent = ({ budgets }: TurnState): string =>
  [budgets.action, budgets.bonusAction, budgets.reaction].map(({ min, max, of }) => `${min}-${max}/${of}`).join(' ');
const during = { turn: { round: 1, combatant: 'bear' } };

describe('where the latest use is carried out', () => {
  const now = { round: 1, combatant: 'merric' };
  const hostOf = (
    use: ReturnType<typeof createUse>,
    features: string[] = [],
    before: TurnInput['uses'] = [],
  ): unknown => {
    const { latest } = stateOf([...before, use], features, { now: use.turn });
    if (!latest) return undefined;
    const machine = latest.machine === 'turn' ? turn2024({ features: new Set(features) }) : reaction2024;
    expect(machine.nodes.map(({ id }) => id)).toContain(latest.host);
    return [latest.machine, latest.host, latest.certainty];
  };

  test.each([
    ['an attack', createAttack(), ['turn', 'action.attacking', 'certain']],
    ['an attack that only began', createAttack({ kind: 'begun' }), ['turn', 'action.attacking', 'certain']],
    ['another action', createUse(), ['turn', 'action.underway', 'certain']],
    ['a Bonus Action', createUse({ activation: 'bonus' }), ['turn', 'bonus.underway', 'certain']],
    ['a Reaction', createUse({ activation: 'reaction' }), ['reaction', 'underway', 'certain']],
    ["an attack in another's turn", createAttack(during), ['reaction', 'underway', 'certain']],
    ['what costs nothing', createUse({ activation: null }), ['turn', 'acting', 'certain']],
    [
      "what costs nothing in another's turn",
      createUse({ activation: null, ...during }),
      ['turn', 'waiting', 'certain'],
    ],
  ])('%s', (_case, use, host) => {
    expect(hostOf(use)).toEqual(host);
  });

  test('an extra attack runs in the region of what allowed it', () => {
    const second = createAttack({ id: '2' }, { target: 'Scene.scene.Token.wolf' });
    expect(hostOf(second, [], [createAttack({ id: '1' })])).toEqual(['turn', 'grant.cleave.spent', 'certain']);
    expect(hostOf(second, ['extra-attack'], [createAttack({ id: '1' })])).toEqual([
      'turn',
      'action.attacking',
      'possible',
    ]);
  });

  test('only the turn being taken now counts', () => {
    expect(stateOf([createUse()], [], { now: { ...now, round: 2 } }).latest).toBeUndefined();
    expect(stateOf([createUse()]).latest).toBeUndefined();
  });
});

describe('budgets', () => {
  test('nothing is spent at the start', () => {
    const state = stateOf([]);
    expect(spent(state)).toBe('0-0/1 0-0/1 0-0/1');
    expect(state.active.get('action.available')).toBe('certain');
  });

  test('uses cost what their activation says, and other activations nothing', () => {
    const uses = ['action', 'bonus', 'reaction', 'legendary', null].map((activation, index) =>
      createUse({ id: `${index}`, activation }),
    );
    expect(spent(stateOf(uses))).toBe('1-1/1 1-1/1 1-1/1');
  });

  test("an action in another's turn is a Reaction", () => {
    expect(spent(stateOf([createUse(during)]))).toBe('0-0/1 0-0/1 1-1/1');
    expect(spent(stateOf([createAttack(during)]))).toBe('0-0/1 0-0/1 1-1/1');
  });

  test('a card nothing was rolled for costs nothing yet', () => {
    expect(spent(stateOf([createUse({ kind: 'begun' })]))).toBe('0-0/1 0-0/1 0-0/1');
  });

  test('Action Surge gives a second action, and spending more than there is shows', () => {
    const surge = createUse({ id: 'surge', activation: null, identifier: 'action-surge' });
    const magic = createUse({ id: 'magic' });
    const more = createUse({ id: 'more' });
    const state = stateOf([surge, magic], ['action-surge']);
    expect(spent(state)).toBe('1-1/2 0-0/1 0-0/1');
    expect(state.active.get('surge.spent')).toBe('certain');
    expect(spent(stateOf([magic, more]))).toBe('2-2/1 0-0/1 0-0/1');
  });

  test('what another module recorded counts, without being counted twice', () => {
    const recorded = { action: 1, bonusAction: 1 };
    expect(spent(stateOf([createUse()], [], { recorded }))).toBe('1-1/1 1-1/1 0-0/1');
  });

  test('a spell slot used in the own turn shows', () => {
    expect(stateOf([createUse({ spellSlot: true })]).active.get('slot.spent')).toBe('certain');
    // One used in another's turn leaves that of the own turn.
    expect(stateOf([createUse({ spellSlot: true, ...during })], [], { current: false }).slot).toBe('available');
  });

  describe('casting a spell with a slot', () => {
    const slot = (...given: Parameters<typeof stateOf>): string[] =>
      [...stateOf(...given).active].filter(([id]) => id.startsWith('slot.')).map(entry => entry.join(' '));
    const casting = (...costs: Budget[]): Partial<TurnInput> => ({
      casting: { costs: new Set(costs), slotsLeft: true },
    });

    test('spends what it is cast with as well', () => {
      const cast = stateOf([createUse({ spellSlot: true })]);
      expect(spent(cast)).toBe('1-1/1 0-0/1 0-0/1');
      expect(cast.active.get('action.spent')).toBe('certain');
      expect(spent(stateOf([createUse({ spellSlot: true, activation: 'bonus' })]))).toBe('0-0/1 1-1/1 0-0/1');
    });

    test('takes something to cast it with', () => {
      const acted = [createUse()];
      expect(slot([])).toEqual(['slot.available certain']);
      expect(slot(acted)).toEqual(['slot.unavailable certain']);
      expect(slot(acted, [], casting('action', 'bonusAction'))).toEqual(['slot.available certain']);
      const both = [...acted, createUse({ id: '2', activation: 'bonus' })];
      expect(slot(both, [], casting('action', 'bonusAction'))).toEqual(['slot.unavailable certain']);
    });

    test('may not be possible, if it is not certain what was spent', () => {
      // The second attack was made with a Bonus Action, or not at all as the rules allow.
      const uses = [
        createAttack({ id: '1' }, { mastery: null, properties: ['lgt'] }),
        createAttack({ id: '2' }, { mastery: 'nick', properties: ['lgt'], weapon: 'dagger' }),
      ];
      expect(slot(uses, [], casting('bonusAction')).sort()).toEqual([
        'slot.available possible',
        'slot.unavailable possible',
      ]);
    });

    test('takes a slot, and being able to act', () => {
      expect(slot([], [], { casting: { costs: new Set(['action']), slotsLeft: false } })).toEqual([
        'slot.unavailable certain',
      ]);
      expect(slot([], [], { incapacitated: true })).toEqual(['slot.unavailable certain']);
      expect(slot([createUse({ spellSlot: true })], [], { incapacitated: true })).toEqual(['slot.spent certain']);
    });
  });
});

describe('what the combatant cannot use', () => {
  const bear = { capabilities: new Set<Capability>() };

  test('is unavailable', () => {
    const state = stateOf([], [], bear);
    expect([...state.accessible]).toEqual([]);
    const unavailable = [...state.active.keys()].filter(id => id.endsWith('.unavailable'));
    expect(unavailable).toEqual(
      expect.arrayContaining(['bonus.unavailable', 'slot.unavailable', 'grant.cleave.unavailable']),
    );
    expect(state.active.has('bonus.available')).toBe(false);
  });

  test('is accessible after all once it is seen to be used', () => {
    const uses = [createUse({ id: '1', activation: 'bonus' }), createUse({ id: '2', spellSlot: true })];
    expect([...stateOf(uses, [], bear).accessible]).toEqual(['bonus', 'slot']);
    const surge = createUse({ activation: null, identifier: 'action-surge' });
    expect([...stateOf([surge], [], bear).accessible]).toEqual(['surge']);
    const begun = createUse({ kind: 'begun', activation: 'bonus' });
    expect([...stateOf([begun], [], { ...bear, now: begun.turn }).accessible]).toEqual(['bonus']);
    const twice = [createAttack({ id: '1' }), createAttack({ id: '2' }, { target: 'Scene.scene.Token.wolf' })];
    expect([...stateOf(twice, [], bear).accessible]).toEqual(['grant.cleave']);
  });

  test('is not offered as an extra attack', () => {
    const light = createAttack({}, { mastery: null, properties: ['lgt'] });
    expect(stateOf([light]).extras.map(({ grant }) => grant)).toEqual(['light']);
    expect(stateOf([light], [], bear).extras).toEqual([]);
  });
});

describe('a combatant that cannot act', () => {
  const down = { incapacitated: true, capabilities: new Set<Capability>(['bonus-action', 'cleave']) };

  test('has nothing available, and can get to it again', () => {
    const { active, reaction } = stateOf([], [], down);
    expect([...active.keys()]).toEqual(expect.arrayContaining(['action.unavailable', 'bonus.unavailable']));
    expect([...active.keys()]).not.toContain('action.available');
    expect([...reaction.keys()]).toEqual(['unavailable']);
    const machine = turn2024(undefined, { accessible: new Set(), incapacitated: true });
    expect(machine.transitions.find(({ from }) => from === 'action.unavailable')?.to).toBe('action.available');
  });

  test('has still spent what it spent, but gets nothing more out of it', () => {
    const { active, extras, attacksLeft } = stateOf([createAttack()], ['extra-attack'], down);
    expect(attacksLeft).toBeUndefined();
    expect(active.get('action.spent')).toBe('certain');
    expect(active.get('bonus.unavailable')).toBe('certain');
    expect(active.get('grant.cleave.unavailable')).toBe('certain');
    expect(extras).toEqual([]);
  });
});

describe('a Multiattack', () => {
  const ITEMS = ['Rend', 'Tail', 'Sleep Breath', 'Holy Burst', 'Constrict'].map(name => ({ id: name, name }));
  const planOf = (text: string): MultiattackPlan => readMultiattack(text, ITEMS);
  const bear = planOf('The bear makes two Rend attacks.');
  const opener = createUse({ id: 'multi', identifier: 'multiattack' });
  const attack = (id: string, item = 'Rend'): RecordedUse =>
    createAttack({ id, activity: { item: `Actor.bear.Item.${item}`, id: 'attack' } }, { mastery: null });
  const other = (id: string, item: string): RecordedUse =>
    createUse({ id, activity: { item: `Actor.bear.Item.${item}`, id: 'use' } });
  const inner = (state: TurnState): string[] =>
    [...state.active].filter(([id]) => id.startsWith('action.')).map(([id, activity]) => `${id} ${activity}`);
  const run = (multiattack: MultiattackPlan, ...uses: RecordedUse[]): TurnState => stateOf(uses, [], { multiattack });

  test('opens the Attack action, and pays once for all of its attacks', () => {
    const begun = run(bear, opener);
    expect(spent(begun)).toBe('1-1/1 0-0/1 0-0/1');
    expect(begun.attacksLeft).toEqual({ min: 2, max: 2 });
    expect(inner(begun)).toEqual([
      'action.attacking certain',
      'action.multiattack certain',
      'action.multiattack.0.0.left-2 certain',
    ]);
    const half = run(bear, opener, attack('1'));
    expect(inner(half)).toContain('action.multiattack.0.0.left-1 certain');
    expect(half.uses[1]?.ways?.map(({ grant }) => grant)).toEqual(['multiattack']);
    const done = run(bear, opener, attack('1'), attack('2'));
    expect(spent(done)).toBe('1-1/1 0-0/1 0-0/1');
    expect(inner(done)).toEqual(['action.spent certain']);
    // One more than it allows is not explained by anything.
    expect(run(bear, opener, attack('1'), attack('2'), attack('3')).uses.at(-1)?.ways).toEqual([]);
  });

  test('is engaged by itself or one of its attacks, and by nothing else', () => {
    const dragon = planOf('The dragon makes three Rend attacks. It can replace one attack with a use of Sleep Breath.');
    const now = opener.turn;
    const engaged = (uses: RecordedUse[], input: Partial<TurnInput> = {}): boolean =>
      stateOf(uses, [], { multiattack: dragon, now, ...input }).multiattackEngaged;
    expect(engaged([])).toBe(false);
    expect(engaged([other('breath', 'Sleep Breath')])).toBe(false);
    expect(engaged([other('dash', 'Dash')])).toBe(false);
    expect(engaged([opener])).toBe(true);
    expect(engaged([attack('1')])).toBe(true);
    expect(engaged([{ ...attack('1'), kind: 'begun' }])).toBe(true);
    expect(engaged([opener], { current: false, now: during.turn })).toBe(false);
  });

  test('is recognized by its attacks if it was not declared', () => {
    const one = run(bear, attack('1'));
    expect(spent(one)).toBe('1-1/1 0-0/1 0-0/1');
    expect(one.attacksLeft).toEqual({ min: 0, max: 1 });
    expect(one.active.get('action.attacking')).toBe('possible');
    expect(inner(run(bear, attack('1'), attack('2')))).toEqual(['action.spent certain']);
  });

  test('what takes the place of two attacks costs two, and only once', () => {
    const dragon = planOf(
      'The dragon makes three Rend attacks. It can replace two attacks with a use of Sleep Breath.',
    );
    const breath = run(dragon, opener, other('breath', 'Sleep Breath'));
    expect(breath.attacksLeft).toEqual({ min: 1, max: 1 });
    expect(spent(breath)).toBe('1-1/1 0-0/1 0-0/1');
    const late = run(dragon, opener, attack('1'), attack('2'), other('breath', 'Sleep Breath'));
    expect(late.attacksLeft).toEqual({ min: 1, max: 1 });
    expect(spent(late)).toBe('2-2/1 0-0/1 0-0/1');
  });

  test('by itself, what could take the place of an attack is an action of its own', () => {
    const dragon = planOf('The dragon makes three Rend attacks. It can replace one attack with a use of Sleep Breath.');
    const breath = run(dragon, other('breath', 'Sleep Breath'));
    expect(inner(breath)).toEqual(['action.spent certain']);
  });

  test('of several routines, those that fit stay possible', () => {
    const planetar = planOf('The planetar makes three Rend attacks or uses Holy Burst twice.');
    expect(run(planetar, opener).attacksLeft).toEqual({ min: 2, max: 3 });
    expect(inner(run(planetar, opener))).toContain('action.multiattack.1.0.left-2 possible');
    const chosen = run(planetar, opener, other('1', 'Holy Burst'));
    expect(chosen.attacksLeft).toEqual({ min: 1, max: 1 });
    expect(inner(chosen)).toContain('action.multiattack.1.0.left-1 certain');
  });

  test('what can be left out does not keep it open for sure', () => {
    const marilith = planOf('The marilith makes one Rend attack and can use Constrict.');
    const state = run(marilith, opener, attack('1'));
    expect(state.attacksLeft).toEqual({ min: 0, max: 1 });
    expect(state.active.get('action.attacking')).toBe('possible');
  });

  test('its attacks are carried out in the count they are made at, also while they have only begun', () => {
    const now = opener.turn;
    const hostOf = (...uses: RecordedUse[]): unknown => stateOf(uses, [], { multiattack: bear, now }).latest?.host;
    expect(hostOf(opener)).toBeUndefined();
    expect(hostOf(opener, attack('1'))).toBe('action.multiattack.0.0.left-2');
    const begun: RecordedUse = { ...attack('2'), kind: 'begun' };
    expect(hostOf(opener, attack('1'), begun)).toBe('action.multiattack.0.0.left-1');
    expect(hostOf(begun)).toBe('action.multiattack.0.0.left-2');
  });

  test("an attack in another's turn, or for a Bonus Action, is not part of it", () => {
    expect(spent(run(bear, opener, { ...attack('1'), ...during }))).toBe('1-1/1 0-0/1 1-1/1');
    const bonus = { ...attack('1'), activation: 'bonus' };
    expect(run(bear, opener, bonus).attacksLeft).toEqual({ min: 2, max: 2 });
  });
});

describe('attacks', () => {
  test('the Attack action stays open while attacks are left', () => {
    const one = stateOf([createAttack({}, { mastery: null })], ['extra-attack']);
    expect(one.attacksLeft).toEqual({ min: 1, max: 1 });
    expect(one.active.get('action.attacking')).toBe('certain');
    const two = stateOf(
      [createAttack({ id: '1' }, { mastery: null }), createAttack({ id: '2' }, { mastery: null })],
      ['extra-attack'],
    );
    expect(two.attacksLeft).toBeUndefined();
    expect(two.active.get('action.spent')).toBe('certain');
  });

  test('a hit with Cleave allows another attack, and a miss does not', () => {
    expect(stateOf([createAttack()]).extras).toEqual([{ grant: 'cleave', state: 'available', certainty: 'certain' }]);
    expect(stateOf([createAttack({}, { hit: undefined })]).extras).toEqual([
      { grant: 'cleave', state: 'available', certainty: 'possible' },
    ]);
    const missed = stateOf([createAttack({}, { hit: false })]);
    expect(missed.extras).toEqual([]);
    expect(missed.active.get('grant.cleave.unavailable')).toBe('certain');
  });

  test('a second attack that must be, or may be, the extra one', () => {
    const second = createAttack({ id: '2' }, { target: 'Scene.scene.Token.wolf' });
    const forced = stateOf([createAttack({ id: '1' }), second]);
    expect(forced.extras).toEqual([{ grant: 'cleave', state: 'spent', certainty: 'certain' }]);
    expect(forced.uses[1]?.ways?.map(({ grant }) => grant)).toEqual(['cleave']);

    const either = stateOf([createAttack({ id: '1' }), second], ['extra-attack']);
    expect(either.extras).toEqual([{ grant: 'cleave', state: 'spent', certainty: 'possible' }]);
    expect(either.attacksLeft).toEqual({ min: 0, max: 1 });
    expect(either.active.get('action.attacking')).toBe('possible');
    expect(either.active.get('action.spent')).toBe('possible');
  });

  test('an extra attack that costs a Bonus Action needs one', () => {
    const attack = createAttack({ id: '1' }, { mastery: null });
    const features = ['polearm-master'];
    expect(stateOf([attack], features).extras.map(({ grant }) => grant)).toEqual(['polearm-master']);
    expect(stateOf([attack, createUse({ activation: 'bonus' })], features).extras).toEqual([]);
  });

  test('the number of attacks of a Multiattack is not known', () => {
    const attacks = ['1', '2', '3'].map(id => createAttack({ id }, { mastery: null }));
    const state = stateOf(attacks, [], { multiattack: UNKNOWN_MULTIATTACK });
    expect(spent(state)).toBe('1-1/1 0-0/1 0-0/1');
    expect(state.attacksLeft).toBeUndefined();
    expect(state.attacksUncounted).toBe(true);
    expect(state.active.get('action.attacking')).toBe('certain');
  });

  test('a legendary attack costs nothing', () => {
    expect(spent(stateOf([createAttack({ activation: 'legendary', ...during })]))).toBe('0-0/1 0-0/1 0-0/1');
  });

  test("in another's turn, only waiting shows", () => {
    const state = stateOf([createAttack()], [], { current: false });
    expect([...state.active.keys()]).toEqual(['waiting']);
    expect(state.extras).toEqual([]);
  });
});

describe('an action of several turns', () => {
  test('takes the Action of the turn it is begun in', () => {
    const casting = createUse({ activation: 'minute' });
    const state = stateOf([casting], [], { now: casting.turn });
    expect(spent(state)).toBe('1-1/1 0-0/1 0-0/1');
    expect(state.latest?.host).toBe('action.underway');
  });

  test('takes the Action of each turn after it, besides whatever else does', () => {
    expect(spent(stateOf([], [], { continued: 'action' }))).toBe('1-1/1 0-0/1 0-0/1');
    expect(spent(stateOf([createUse()], [], { continued: 'action' }))).toBe('2-2/1 0-0/1 0-0/1');
  });
});
