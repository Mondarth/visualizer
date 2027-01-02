import { describe, expect, test } from 'vitest';

import type { DamageFinding, Finding, JudgedTarget, Judgement } from '@module/dnd5e/compare/compare';
import { compare } from '@module/dnd5e/compare/compare';
import type { DamagePart, Rule, Defences, Evidence, TargetEvidence } from '@module/dnd5e/compare/evidence';

const BEAR = 'Actor.bear';
const NONE = { types: [], bypasses: [] };
const against = (...types: string[]) => ({ types, bypasses: [] });
const defences = (more: Partial<Defences> = {}): Defences => ({
  ac: 15,
  immunity: NONE,
  resistance: NONE,
  vulnerability: NONE,
  modifiers: {},
  modifierBypasses: [],
  ...more,
});
const part = (amount: number, type = 'fire', properties: string[] = []): DamagePart => ({ amount, type, properties });
const ATTACK: Rule = { kind: 'attack', onSave: 'none' };
const FIREBALL: Rule = { kind: 'save', dc: 15, onSave: 'half' };
const OTHER: Rule = { kind: 'other', onSave: 'none' };

const evidence = (rule: Rule, target: TargetEvidence, more: Partial<Evidence> = {}): Evidence => ({
  id: 1,
  card: 'card',
  rule,
  damage: { 'ChatMessage.damage': [part(28)] },
  targets: { [BEAR]: { defences: defences(), ...target } },
  ...more,
});
const judged = (target: JudgedTarget, applied = true): Judgement => ({
  applied,
  finished: applied,
  targets: { [BEAR]: target },
});
const damageIn = (findings: Finding[]): DamageFinding | undefined =>
  findings.find(({ step }) => step === 'damage') as DamageFinding | undefined;

/**
 * Work out the damage that somebody takes of something that always works.
 * @param parts - The damage
 * @param has - What the target has against it
 * @returns The damage
 */
const taken = (parts: DamagePart[], has: Partial<Defences>): number | undefined =>
  damageIn(compare(evidence(OTHER, { defences: defences(has), applied: -1 }, { damage: { roll: parts } })))?.expected;

describe('the damage that is expected', () => {
  test.each<[string, DamagePart[], Partial<Defences>, number]>([
    ['nothing against it', [part(7), part(4, 'cold')], {}, 11],
    ['immunity', [part(7), part(4, 'cold')], { immunity: against('fire') }, 4],
    ['immunity to everything', [part(7)], { immunity: against('ALL') }, 0],
    ['resistance, rounded down for each type', [part(7), part(5, 'cold')], { resistance: against('fire', 'cold') }, 5],
    ['vulnerability', [part(7)], { vulnerability: against('fire') }, 14],
    ['both, which do not cancel out', [part(7)], { resistance: against('fire'), vulnerability: against('fire') }, 6],
    [
      'resistance that magic gets around',
      [part(7, 'slashing', ['mgc'])],
      { resistance: { types: ['slashing'], bypasses: ['mgc'] } },
      7,
    ],
    [
      'which it does for weapons only',
      [part(8, 'fire', ['mgc'])],
      { resistance: { types: ['fire'], bypasses: ['mgc'] } },
      4,
    ],
    ['resistance to falling', [part(8, 'bludgeoning', ['falling'])], { resistance: against('falling') }, 4],
    ['a reduction, once for all parts', [part(2), part(9)], { modifiers: { fire: -3 } }, 8],
    ['a reduction of everything', [part(2), part(9, 'cold')], { modifiers: { ALL: -4 } }, 7],
    [
      'a reduction that magic gets around',
      [part(9, 'slashing', ['mgc'])],
      { modifiers: { slashing: -3 }, modifierBypasses: ['mgc'] },
      9,
    ],
    ['a reduction of something else', [part(9)], { modifiers: { cold: -3, fire: 0 } }, 9],
    ['an increase', [part(9)], { modifiers: { fire: 3 } }, 12],
    ['a threshold that is not reached', [part(9)], { threshold: 10 }, 0],
    ['a threshold that is reached', [part(10)], { threshold: 10 }, 10],
  ])('takes account of %s', (_name, parts, has, amount) => {
    expect(taken(parts, has)).toBe(amount);
  });
});

describe('an attack', () => {
  const attack = { total: 17, critical: false, fumble: false, hit: true };

  test('is as expected if it hits what it reaches, and does what was rolled', () => {
    expect(compare(evidence(ATTACK, { applied: 28 }, { attack }))).toMatchObject([
      {
        target: BEAR,
        step: 'hit',
        nodes: ['attacking'],
        expected: true,
        actual: true,
        total: 17,
        against: 15,
        result: 'expected',
      },
      { step: 'damage', expected: 28, actual: 28, share: 1, result: 'expected', reasons: [] },
    ]);
  });

  test('differs if it hits an Armor Class it does not reach, and its damage is held against the hit', () => {
    const findings = compare(evidence(ATTACK, { applied: 28 }, { attack: { ...attack, total: 14 } }));
    expect(findings.map(({ result }) => result)).toEqual(['differs', 'expected']);
  });

  test('goes by the roll and the Armor Class that a module used, if they are known', () => {
    const known = evidence(ATTACK, {}, { attack: { ...attack, total: 14 } });
    expect(compare(known, { ...judged({ hit: true, ac: 16 }, false), attackTotal: 18 })).toMatchObject([
      { total: 18, against: 16, result: 'expected' },
    ]);
    expect(compare(known, judged({ hit: true, ac: null }, false))).toMatchObject([{ result: 'unknown' }]);
  });

  test('misses with a fumble, and can hit anything with a critical hit', () => {
    expect(compare(evidence(ATTACK, {}, { attack: { ...attack, fumble: true, hit: false } }))[0]?.result).toBe(
      'expected',
    );
    const lucky = compare(evidence(ATTACK, {}, { attack: { ...attack, total: 14, critical: true } }));
    expect(lucky).toMatchObject([{ result: 'unknown', reasons: ['autoHit'] }]);
  });

  test('is not judged if nobody says which of several targets it hit', () => {
    const several = evidence(ATTACK, { applied: 28 }, { attack });
    expect(compare({ ...several, targets: { ...several.targets, 'Actor.wolf': {} } })).toEqual([]);
    expect(compare(evidence(ATTACK, { applied: 28 }))).toEqual([]);
    expect(compare(evidence(ATTACK, {}, { attack: {} }))).toEqual([]);
  });

  test('does nothing on a miss, except with Graze', () => {
    const missed = { ...attack, total: 3, hit: false };
    const applied = { applied: 4 };
    expect(damageIn(compare(evidence(ATTACK, applied, { attack: missed })))).toMatchObject({
      result: 'differs',
      expected: 0,
      nodes: ['attacking'],
    });
    const graze = damageIn(compare(evidence(ATTACK, applied, { attack: { ...missed, mastery: 'graze' } })));
    expect(graze).toMatchObject({ result: 'unknown', reasons: ['graze'] });
  });

  test('is explained by Uncanny Dodge only if that makes up the whole difference', () => {
    const at = (applied: number): DamageFinding | undefined =>
      damageIn(compare(evidence(ATTACK, { applied }, { attack }), judged({ hit: true, uncannyDodge: true })));
    expect(at(14)).toMatchObject({ result: 'explained', reasons: ['uncannyDodge'], share: 0.5 });
    expect(at(28)).toMatchObject({ result: 'differs', expected: 14 });
  });
});

describe('a save', () => {
  const saved = { total: 17, dc: 15, success: true };
  const failed = { total: 9, dc: 15, success: false };
  const after = (target: TargetEvidence, judgement?: Judgement, more?: Partial<Evidence>): Finding[] =>
    compare(evidence(FIREBALL, target, more), judgement);

  test('halves the damage', () => {
    expect(after({ save: saved, applied: 14 }).map(({ result }) => result)).toEqual(['expected', 'expected']);
    expect(after({ save: failed, applied: 28 }).map(({ result }) => result)).toEqual(['expected', 'expected']);
  });

  test('that is ignored shows at the damage', () => {
    expect(after({ save: saved, applied: 28 })).toMatchObject([
      { step: 'save', result: 'expected' },
      { step: 'damage', nodes: ['saved.apply', 'resisting'], expected: 14, actual: 28, share: 0.5, result: 'differs' },
    ]);
  });

  test('differs if its outcome or its DC is another', () => {
    expect(after({ save: { ...failed, success: true } })).toMatchObject([
      { expected: false, actual: true, result: 'differs' },
    ]);
    expect(after({ save: { ...saved, dc: 13 } })).toMatchObject([{ otherDc: 13, result: 'differs' }]);
    expect(after({ save: { success: true } })).toMatchObject([{ result: 'unknown' }]);
  });

  test('can be made with Legendary Resistance, which no roll shows', () => {
    const known = { defences: defences({ legendaryResistance: true }), save: failed };
    expect(after(known, judged({ saved: true }, false))).toMatchObject([
      { result: 'unknown', reasons: ['legendaryResistance'] },
    ]);
  });

  test('goes by the total that a module used, such as with cover', () => {
    expect(after({ save: { ...failed, total: 14 } }, judged({ saved: true, saveTotal: 16 }, false))).toMatchObject([
      { total: 16, result: 'expected' },
    ]);
  });

  test('with Evasion spares whoever makes it, and halves the damage otherwise', () => {
    const evasion = 'whole';
    expect(damageIn(after({ save: saved }, judged({ saved: true, evasion })))).toMatchObject({
      actual: 0,
      result: 'explained',
      reasons: ['evasion'],
    });
    expect(damageIn(after({ save: failed, applied: 14 }, judged({ evasion })))).toMatchObject({
      share: 0.5,
      result: 'explained',
    });
    expect(damageIn(after({ save: failed, applied: 28 }, judged({ evasion: 'saved' })))).toMatchObject({
      share: 1,
      result: 'expected',
    });
    // Ignoring the save makes it half, which would be right without Evasion.
    expect(damageIn(after({ save: saved, applied: 14 }, judged({ saved: true, evasion })))).toMatchObject({
      expected: 0,
      result: 'differs',
    });
  });

  test('can leave everything or nothing', () => {
    const left = (onSave: Rule['onSave'], applied: number): string | undefined =>
      damageIn(compare(evidence({ ...FIREBALL, onSave }, { save: saved, applied })))?.result;
    expect([left('full', 28), left('none', 5)]).toEqual(['expected', 'differs']);
  });

  test('accepts the rounding of either order', () => {
    const parts = { damage: { roll: [part(7)] } };
    const resistant = { defences: defences({ resistance: against('fire') }), save: saved };
    // 7 × ½ = 3.5, halved again.
    expect(damageIn(after({ ...resistant, applied: 1 }, undefined, parts))).toMatchObject({ result: 'expected' });
    const vulnerable = {
      defences: defences({ resistance: against('fire'), vulnerability: against('fire') }),
      save: saved,
    };
    expect(damageIn(after({ ...vulnerable, applied: 3 }, undefined, parts))).toMatchObject({ result: 'expected' });
    expect(damageIn(after({ ...vulnerable, applied: 4 }, undefined, parts))).toMatchObject({ result: 'differs' });
  });
});

describe('what cannot be told', () => {
  test('is damage that has not been applied yet, or was taken back', () => {
    const save = { total: 9, dc: 15, success: false };
    expect(damageIn(compare(evidence(FIREBALL, { save })))).toBeUndefined();
    expect(damageIn(compare(evidence(FIREBALL, { save }), judged({}, false)))).toBeUndefined();
    expect(damageIn(compare(evidence(FIREBALL, { save, applied: 0 }), judged({})))).toBeUndefined();
    // It is missing only once the module is done, for whoever it was meant for.
    expect(damageIn(compare(evidence(FIREBALL, { save }), judged({})))).toMatchObject({ actual: 0, result: 'differs' });
    expect(compare(evidence(OTHER, {}), { applied: true, finished: true, targets: {} })).toEqual([]);
  });

  test('is a use without damage, a target nothing is known of, or an activity that is gone', () => {
    expect(compare(evidence(OTHER, { applied: 5 }, { damage: { roll: [part(5, 'temphp')] } }))).toEqual([]);
    const { rule, ...gone } = evidence(OTHER, { applied: 5 });
    expect(rule).toBeDefined();
    expect(compare(gone)).toEqual([]);
    expect(compare({ ...gone, rule: OTHER, targets: { [BEAR]: { applied: 5 } } })).toEqual([]);
  });

  test.each<[string, Partial<Defences>, Partial<Evidence>]>([
    ['apart', {}, { damage: { roll: [part(9), { ...part(4), apart: true as const }] } }],
    ['rules', {}, { special: true }],
    ['traits', { special: true }, {}],
    ['modifier', { modifiers: { fire: null } }, {}],
  ])('is whether a difference is due to: %s', (reason, has, more) => {
    const known = evidence(OTHER, { defences: defences(has), applied: 2 }, more);
    expect(compare(known)).toMatchObject([{ result: 'unknown', reasons: [reason] }]);
  });

  test('is not damage that is meant for somebody else', () => {
    const parts = { damage: { roll: [part(9), { ...part(4), apart: true as const }] } };
    expect(compare(evidence(OTHER, { applied: 9 }, parts), judged({ apart: false }))).toMatchObject([
      { result: 'expected' },
    ]);
    expect(compare(evidence(OTHER, { applied: 13 }, parts), judged({ apart: true }))).toMatchObject([
      { result: 'expected' },
    ]);
  });
});

describe('effects', () => {
  const PRONE = { id: 'prone', name: 'Prone' };
  const SLOWED = { id: 'slowed', name: 'Slowed', onSave: true as const };
  const saveRule: Rule = { kind: 'save', dc: 15, onSave: 'none', effects: [PRONE, SLOWED] };
  const attackRule: Rule = { kind: 'attack', onSave: 'none', effects: [PRONE] };
  const saved = (total: number): TargetEvidence => ({ save: { total, dc: 15, success: total >= 15 } });
  const done = (target: JudgedTarget = {}, more: Partial<Judgement> = {}): Judgement => ({
    ...judged(target),
    gaveEffects: true,
    ...more,
  });
  const effectsIn = (rule: Rule, target: TargetEvidence, judgement?: Judgement, more: Partial<Evidence> = {}) =>
    compare(evidence(rule, target, { damage: {}, ...more }), judgement).find(({ step }) => step === 'effects');

  test.each<[string, number, string[], object]>([
    ['all after a failed save', 9, ['prone', 'slowed'], { result: 'expected', expected: ['Prone', 'Slowed'] }],
    ['some after a successful one', 17, ['slowed'], { result: 'expected', expected: ['Slowed'] }],
    ['one that the save prevents', 17, ['prone', 'slowed'], { result: 'differs', actual: ['Prone', 'Slowed'] }],
    ['one missing', 9, ['slowed'], { result: 'differs', actual: ['Slowed'], nodes: ['failed.apply', 'resisting'] }],
    ['none', 17, [], { result: 'differs', actual: [], nodes: ['saved.apply', 'resisting'] }],
  ])('are compared after a save: %s', (_name, total, effects, found) => {
    expect(effectsIn(saveRule, { ...saved(total), effects }, done({ saved: total >= 15 }))).toMatchObject(found);
  });

  test.each<[string, boolean, string[], string | undefined]>([
    ['given on a hit', true, ['prone'], 'expected'],
    ['missing on a hit', true, [], 'differs'],
    ['given on a miss', false, ['prone'], 'differs'],
    ['not given on a miss', false, [], undefined],
  ])('are compared after an attack: %s', (_name, hit, effects, result) => {
    const attack = { attack: { total: hit ? 18 : 3, hit } };
    expect(effectsIn(attackRule, { effects }, done({ hit }), attack)?.result).toBe(result);
  });

  test('can still be applied, unless a module that does so is done', () => {
    const failed = { ...saved(9), effects: ['slowed'] };
    const { gaveEffects, ...waiting } = done({ saved: false });
    expect(gaveEffects).toBe(true);
    expect(effectsIn(saveRule, failed)).toBeUndefined();
    expect(effectsIn(saveRule, failed, waiting)).toBeUndefined();
    expect(effectsIn(saveRule, failed, done({}, { targets: {} }))).toBeUndefined();
    // What should not be there differs at once.
    expect(effectsIn(saveRule, { ...saved(17), effects: ['prone'] })).toMatchObject({ result: 'differs' });
    // Nothing is known before the save, or of what has no effects.
    expect(effectsIn(saveRule, { effects: ['prone'] })).toBeUndefined();
    expect(effectsIn(OTHER, {}, done())).toBeUndefined();
  });

  test('are missing also on targets that only the module knows', () => {
    const bless: Rule = { kind: 'other', onSave: 'none', effects: [PRONE] };
    const known = { id: 1, card: 'card', rule: bless, damage: {}, targets: {} };
    expect(compare(known, done())).toMatchObject([{ target: BEAR, step: 'effects', result: 'differs', actual: [] }]);
    expect(compare(known)).toEqual([]);
  });

  test('are uncertain where something else decides over them, but not if there are too many', () => {
    const uncertain = { result: 'unknown', reasons: ['choice'] };
    const attack = { attack: { total: 18, hit: true } };
    expect(effectsIn(saveRule, saved(9), done({ saved: false }, { choosesEffects: true }))).toMatchObject(uncertain);
    expect(effectsIn(attackRule, {}, done({ hit: true, saved: true }), attack)).toMatchObject(uncertain);
    const both = { ...saved(17), effects: ['prone', 'slowed'] };
    expect(effectsIn(saveRule, both, done({ saved: true }, { choosesEffects: true }))).toMatchObject({
      result: 'differs',
      reasons: [],
    });
  });
});

describe('healing', () => {
  const house = { set: 'Potions', formula: '@healing.most', cost: 'action', paid: true };
  const potion = (amount: number, type = 'healing'): DamagePart => ({ ...part(amount, type), most: 10 });
  const heal = (target: TargetEvidence, rule: Partial<Rule> = {}, parts = [potion(7)]): Finding[] =>
    compare(evidence({ ...OTHER, ...rule }, target, { damage: { roll: parts } }));

  test('gives what was rolled, unless less was missing', () => {
    expect(heal({ applied: -7 })).toMatchObject([
      { step: 'healing', nodes: ['apply'], expected: 7, actual: 7, result: 'expected' },
    ]);
    expect(heal({ applied: -4, full: true })).toMatchObject([{ result: 'explained', reasons: ['full'] }]);
    expect(heal({ applied: -4 })).toMatchObject([{ expected: 7, actual: 4, result: 'differs', reasons: [] }]);
    expect(heal({ applied: -9, full: true })).toMatchObject([{ result: 'differs' }]);
  });

  test('is not compared before it is given, once it is taken back, or if more than healing adds up', () => {
    expect(heal({})).toEqual([]);
    expect(heal({ applied: 0 })).toEqual([]);
    expect(heal({ applied: -7 }, {}, [potion(7), potion(3, 'maximum')])).toEqual([]);
    expect(heal({ applied: -7 }, {}, [potion(7), part(3, 'temphp')])).toMatchObject([{ result: 'expected' }]);
    expect(compare(evidence(OTHER, {}, { damage: { roll: [potion(7)] } }), judged({}))).toEqual([]);
  });

  test('goes by what the target has for healing, and not for damage', () => {
    const everything = { resistance: against('ALL'), modifiers: { ALL: -3 }, threshold: 20 };
    expect(heal({ applied: -7, defences: defences(everything) })).toMatchObject([{ result: 'expected' }]);
    const halved = defences({ resistance: against('healing') });
    expect(heal({ applied: -3, defences: halved })).toMatchObject([{ result: 'expected', expected: 3 }]);
    expect(heal({ applied: -5, defences: halved }, { house })).toMatchObject([{ result: 'explained' }]);
    expect(heal({ applied: -5, defences: defences({ special: true }) })).toMatchObject([
      { result: 'unknown', reasons: ['traits'] },
    ]);
    const odd = defences({ modifiers: { healing: null } });
    expect(heal({ applied: -5, defences: odd })).toMatchObject([{ result: 'unknown', reasons: ['modifier'] }]);
  });

  test('is explained by a change set only if that makes up the whole difference', () => {
    expect(heal({ applied: -10 })).toMatchObject([{ result: 'differs' }]);
    expect(heal({ applied: -10 }, { house })).toMatchObject([
      { expected: 7, actual: 10, result: 'explained', reasons: ['houseRule'], house },
    ]);
    expect(heal({ applied: -8, full: true }, { house })).toMatchObject([{ result: 'explained' }]);
    expect(heal({ applied: -9 }, { house })).toMatchObject([{ result: 'differs' }]);
    expect(heal({ applied: -7 }, { house })).toMatchObject([{ result: 'expected' }]);
    // Without the most that it could have been, the change set explains nothing.
    expect(heal({ applied: -10 }, { house }, [part(7, 'healing')])).toMatchObject([{ result: 'differs' }]);
  });

  test('is not certain if the change set needs another way to use it', () => {
    expect(heal({ applied: -10 }, { house: { ...house, paid: false } })).toMatchObject([
      { result: 'unknown', reasons: ['houseRuleUnpaid'] },
    ]);
  });
});
