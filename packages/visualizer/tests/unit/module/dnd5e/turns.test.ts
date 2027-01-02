import type { TurnInQuestion, TurnReading } from '@mondarth/visualizer-api';
import { beforeEach, describe, expect, test } from 'vitest';

import { createTurnReader } from '@module/dnd5e/turns';
import { english } from '../../mocks/dnd5e';
import { installFoundryMocks } from '../../mocks/foundry';
import { createActor, createAttack, createUse } from '../../mocks/live';

const TURN = { round: 1, combatant: 'merric' };
const armored = (value: number, items: object[] = []): never =>
  createActor({ items: items as never, system: { attributes: { ac: { value } } } }) as never;
const inQuestion = (more: Partial<TurnInQuestion> = {}): TurnInQuestion => ({
  id: 'merric',
  actor: armored(18),
  uses: [],
  events: [],
  spending: [],
  continued: false,
  current: true,
  now: TURN,
  sets: [],
  ...more,
});
const read = (more: Partial<TurnInQuestion> = {}): TurnReading => createTurnReader().read(inQuestion(more));

beforeEach(() => {
  const { game } = installFoundryMocks();
  game.i18n.localize.mockImplementation(english);
  game.i18n.format.mockImplementation(english);
});

describe('the turn of a combatant in 5e', () => {
  test('reads the Armor Class of a target from the target, and says whose it is', () => {
    const { inform } = read();
    const targets = [{ name: 'Black Bear', actor: armored(11) }];
    const lines = (role: 'source' | 'target'): object[] =>
      inform({ about: 'value', path: 'system.attributes.ac.value', role }, targets);
    expect(lines('source')).toEqual([{ label: 'Armor Class', value: '18' }]);
    expect(lines('target')).toEqual([{ label: 'Black Bear: Armor Class', value: '11' }]);
  });

  test('has the same charts as long as nothing about them changes', () => {
    const reader = createTurnReader();
    const [turn, reaction] = reader.read(inQuestion()).charts;
    const [again, other] = reader.read(inQuestion({ uses: [createUse()] })).charts;
    expect(again?.machine).toBe(turn?.machine);
    expect(other?.machine).toBe(reaction?.machine);
    expect(again?.active).not.toEqual(turn?.active);
  });

  test('takes the highest of what several sources know to be spent', () => {
    const spending = [0, 1].map(action => ({ source: `${action}`, combatant: 'merric', budgets: { action } }));
    expect(read({ spending }).budgets[0]).toMatchObject({ id: 'action', label: 'Action', min: 1, max: 1, of: 1 });
  });

  test('went on with what was begun in an earlier turn', () => {
    expect(read({ continued: true }).budgets[0]).toMatchObject({ min: 1 });
  });

  test('has an Attack action that goes on between its attacks', () => {
    const actor = armored(18, [{ system: { identifier: 'extra-attack' } }]);
    const { charts, notes, latest } = read({ actor, uses: [createAttack()] });
    expect(charts[0]?.ongoing).toBe('action.attacking');
    expect(notes).toEqual(['attacks left: 1']);
    expect(latest).toMatchObject({ chart: 'turn', hosts: ['action.attacking'] });
    expect(read({ actor, uses: [createAttack()], current: false }).notes).toEqual([]);
  });

  test('shows an attack of a Multiattack in the Attack action, once the Multiattack is over', () => {
    const description = { value: '<p>The bear makes two Halberd attacks.</p>' };
    const actor = armored(11, [
      { id: 'multi', name: 'Multiattack', system: { identifier: 'multiattack', description } },
      { id: 'halberd', name: 'Halberd', type: 'weapon', system: { identifier: 'halberd' } },
    ]);
    const { latest } = read({
      actor,
      uses: [createUse({ id: 'multi', identifier: 'multiattack' }), createAttack({ id: 'first' })],
    });
    expect(latest?.hosts).toEqual(['action.multiattack.0.0.left-2', 'action.attacking']);
  });
});
