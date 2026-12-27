import { describe, expect, test } from 'vitest';

import type { TurnInput, TurnState } from '@module/live/turn-state';
import { computeTurnState } from '@module/live/turn-state';
import { reaction2024, turn2024 } from '@module/model/definitions/turn-2024';
import { createAttack, createUse } from '../../mocks/live';

const stateOf = (uses: TurnInput['uses'], features: string[] = [], input: Partial<TurnInput> = {}): TurnState => {
  const state = computeTurnState({ uses, features: new Set(features), recorded: {}, current: true, ...input });
  // Whatever is active has to be in the diagram.
  const nodes = new Set(turn2024(new Set(features)).nodes.map(({ id }) => id));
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
    const machine = latest.machine === 'turn' ? turn2024(new Set(features)) : reaction2024;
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
    expect(hostOf(second, [], [createAttack({ id: '1' })])).toEqual(['turn', 'grant.cleave.used', 'certain']);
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
    expect(stateOf([createUse({ spellSlot: true, ...during })]).active.get('slot.available')).toBe('certain');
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
    expect(stateOf([createAttack()]).extras).toEqual([{ grant: 'cleave', state: 'unlocked', certainty: 'certain' }]);
    expect(stateOf([createAttack({}, { hit: undefined })]).extras).toEqual([
      { grant: 'cleave', state: 'unlocked', certainty: 'possible' },
    ]);
    const missed = stateOf([createAttack({}, { hit: false })]);
    expect(missed.extras).toEqual([]);
    expect(missed.active.get('grant.cleave.locked')).toBe('certain');
  });

  test('a second attack that must be, or may be, the extra one', () => {
    const second = createAttack({ id: '2' }, { target: 'Scene.scene.Token.wolf' });
    const forced = stateOf([createAttack({ id: '1' }), second]);
    expect(forced.extras).toEqual([{ grant: 'cleave', state: 'used', certainty: 'certain' }]);
    expect(forced.uses[1]?.ways?.map(({ grant }) => grant)).toEqual(['cleave']);

    const either = stateOf([createAttack({ id: '1' }), second], ['extra-attack']);
    expect(either.extras).toEqual([{ grant: 'cleave', state: 'used', certainty: 'possible' }]);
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
    const state = stateOf(attacks, ['multiattack']);
    expect(spent(state)).toBe('1-1/1 0-0/1 0-0/1');
    expect(state.attacksLeft).toBeUndefined();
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
