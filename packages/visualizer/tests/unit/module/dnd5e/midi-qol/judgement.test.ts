import { beforeEach, describe, expect, test, vi } from 'vitest';

import type { Judgement } from '@module/dnd5e/compare/compare';
import { midiJudgement } from '@module/dnd5e/midi-qol/judgement';
import { installFoundryMocks } from '../../../mocks/foundry';
import { createMessage } from '../../../mocks/live';

/**
 * Read the decision about one target.
 * @param result - What midi-qol keeps for it
 * @param midi - What else it keeps on the card
 * @returns What was read
 */
function judge(result: object, midi: object = {}): Judgement | undefined {
  const records = { scene: { token: { uuid: 'Token.bear', targets: true, ...result } } };
  const message = createMessage({ rolls: [{ total: 21 }] }, { midi: { records, ...midi } });
  Object.assign(game, { messages: { get: (id: string) => (id === 'card' ? message : undefined) } });
  message.getAssociatedActivity = () => activity as never;
  return midiJudgement('card');
}
let activity: object | undefined;
const settings = (more: object): void => {
  vi.stubGlobal('MidiQOL', { configSettings: () => more });
};
const ATTACKED = { attackRollCount: 1, progress: { finished: true } };

describe('what midi-qol decided', () => {
  beforeEach(() => {
    installFoundryMocks();
    vi.stubGlobal('fromUuidSync', (uuid: string) => (uuid === 'Token.bear' ? { actor: { uuid: 'Actor.bear' } } : null));
    settings({ autoApplyDamage: 'yesCard' });
    activity = {};
  });

  test('is read for each target', () => {
    expect(judge({ hit: true, acDisplay: '11', uncannyDodge: true }, ATTACKED)).toEqual({
      applied: true,
      finished: true,
      attackTotal: 21,
      targets: { 'Actor.bear': { hit: true, ac: 11, uncannyDodge: true } },
    });
    expect(judge({ saved: true, saveTotal: 17, superSaver: true })?.targets).toEqual({
      'Actor.bear': { saved: true, saveTotal: 17, evasion: 'whole' },
    });
    expect(judge({ semiSuperSaver: true })?.targets['Actor.bear']).toEqual({ evasion: 'saved' });
  });

  test('is a miss only once it is done', () => {
    expect(judge({}, ATTACKED)?.targets['Actor.bear']).toEqual({ hit: false });
    expect(judge({}, { attackRollCount: 1 })?.targets['Actor.bear']).toEqual({});
  });

  test('does not include damage that somebody else has to apply', () => {
    settings({ autoApplyDamage: 'no' });
    expect(judge({}, ATTACKED)?.applied).toBe(false);
    vi.stubGlobal('MidiQOL', undefined);
    expect(judge({}, ATTACKED)?.applied).toBe(false);
  });

  test('includes effects only if it applies them, which it needs DAE for', () => {
    const active = (isActive: boolean): void => {
      Object.assign(game, { modules: { get: (id: string) => (id === 'dae' ? { active: isActive } : undefined) } });
    };
    active(true);
    settings({ autoItemEffects: 'applyRemove' });
    expect(judge({}, ATTACKED)?.gaveEffects).toBe(true);
    expect(judge({}, { attackRollCount: 1 })).not.toHaveProperty('gaveEffects');
    active(false);
    expect(judge({}, ATTACKED)).not.toHaveProperty('gaveEffects');
    active(true);
    settings({ autoItemEffects: 'off' });
    expect(judge({}, ATTACKED)).not.toHaveProperty('gaveEffects');
  });

  test.each<[string, object | undefined, object]>([
    ['a condition', { effectCondition: 'target.size < 4' }, {}],
    ['a choice', { midiProperties: { chooseEffects: true } }, {}],
    ['whether the target has them already', { midiProperties: { toggleEffect: true } }, {}],
    ['a macro', { item: { flags: { 'midi-qol': { onUseMacroName: '[preActiveEffects]ItemMacro' } } } }, {}],
    ['Convenient Effects', { midiProperties: { autoCEEffects: 'default' } }, { autoCEEffects: 'cepri' }],
    ['Convenient Effects, for this activity', { midiProperties: { autoCEEffects: 'ceOnly' } }, {}],
    ['an activity that is gone', undefined, {}],
  ])('says so if effects depend on %s', (_name, used, more) => {
    activity = used;
    settings(more);
    expect(judge({})?.choosesEffects).toBe(true);
    activity = { midiProperties: { autoCEEffects: 'itempri' } };
    expect(judge({})).not.toHaveProperty('choosesEffects');
  });

  test('leaves out an Armor Class that is no number, or that the target rolled', () => {
    expect(judge({ acDisplay: '∞' })?.targets['Actor.bear']).toEqual({ ac: null });
    settings({ optionalRules: { activeDefence: true } });
    expect(judge({ acDisplay: '14' })?.targets['Actor.bear']).toEqual({ ac: null });
  });

  test('says whom damage with a condition is meant for', () => {
    const state = { otherDamageMatched: true };
    expect(judge({ otherDamage: true }, { state })?.targets['Actor.bear']).toEqual({ apart: true });
    expect(judge({}, { state })?.targets['Actor.bear']).toEqual({ apart: false });
    expect(judge({ ammunitionDamage: true }, { state: { ammunitionDamageMatched: true } })?.targets).toEqual({
      'Actor.bear': { apart: true },
    });
  });

  test('is nothing for who is no target, a token that is gone, or another card', () => {
    expect(judge({ targets: false })?.targets).toEqual({});
    expect(judge({ uuid: undefined })?.targets).toEqual({});
    expect(midiJudgement('another')).toBeUndefined();
    Object.assign(game, { messages: { get: () => createMessage() } });
    expect(midiJudgement('card')).toBeUndefined();
  });
});
