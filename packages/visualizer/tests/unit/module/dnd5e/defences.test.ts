import { beforeEach, describe, expect, test, vi } from 'vitest';

import { damageTypeName, defencesOf, ruleOf } from '@module/dnd5e/defences';

const NONE = { types: [], bypasses: [] };

describe('what an actor has against damage', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'Roll',
      class {
        readonly isDeterministic: boolean;

        constructor(
          readonly formula: string,
          readonly data: { prof?: number },
        ) {
          if (formula === 'broken') throw new Error('Not a formula');
          this.isDeterministic = !formula.includes('d');
        }

        evaluateSync(): { total?: number } {
          return this.data.prof === undefined ? {} : { total: -this.data.prof };
        }
      },
    );
  });
  const actor = (system: object, more: object = {}): void => {
    vi.stubGlobal('fromUuidSync', () => ({ system, ...more }));
  };

  test('is read from its traits', () => {
    actor({
      attributes: { ac: { value: 15 }, hp: { dt: 10 } },
      traits: {
        di: { value: new Set(['fire']), bypasses: new Set() },
        dr: { value: new Set(['slashing']), bypasses: new Set(['mgc']) },
        dm: { amount: { cold: '-3' }, bypasses: new Set(['sil']) },
      },
    });

    expect(defencesOf('Actor.bear')).toEqual({
      ac: 15,
      threshold: 10,
      immunity: { types: ['fire'], bypasses: [] },
      resistance: { types: ['slashing'], bypasses: ['mgc'] },
      vulnerability: NONE,
      modifiers: { cold: -3 },
      modifierBypasses: ['sil'],
    });
  });

  test('works out what depends on the actor, and does not guess the rest', () => {
    const amount = { fire: '-@prof', cold: '-1d4', acid: 'broken' };
    actor({ traits: { dm: { amount } } }, { getRollData: () => ({ prof: 3 }) });
    expect(defencesOf('Actor.bear')?.modifiers).toEqual({ fire: -3, cold: null, acid: null });

    actor({ traits: { dm: { amount } } });
    expect(defencesOf('Actor.bear')?.modifiers).toEqual({ fire: null, cold: null, acid: null });
  });

  test('says so if there is more than can be worked out', () => {
    actor({ traits: { dr: { custom: 'Damage from doors' } }, resources: { legres: { max: 3 } } });
    expect(defencesOf('Actor.bear')).toMatchObject({ special: true, legendaryResistance: true });
    actor({ traits: { dm: { midi: { physical: '-3' } } }, resources: { legres: { max: 0 } } });
    expect(defencesOf('Actor.bear')).toMatchObject({ special: true });
    expect(defencesOf('Actor.bear')).not.toHaveProperty('legendaryResistance');
  });

  test('is nothing for an actor without any, and unknown for one that is gone', () => {
    actor({});
    expect(defencesOf('Actor.bear')).toEqual({
      immunity: NONE,
      resistance: NONE,
      vulnerability: NONE,
      modifiers: {},
      modifierBypasses: [],
    });
    vi.stubGlobal('fromUuidSync', () => null);
    expect(defencesOf('Actor.bear')).toBeUndefined();
  });
});

describe('what an activity says of its damage', () => {
  const FIREBALL = { item: 'Item.fireball', id: 'cast' };
  const activity = (more: object): void => {
    vi.stubGlobal('fromUuidSync', () => ({ system: { activities: [{ id: 'cast', ...more }] } }));
  };

  test('is what decides over it, and what a save leaves', () => {
    activity({ type: 'save', save: { dc: { value: 15 } }, damage: { onSave: 'half' } });
    expect(ruleOf(FIREBALL)).toEqual({ kind: 'save', dc: 15, onSave: 'half' });
    activity({ type: 'save', save: { dc: { value: null } } });
    expect(ruleOf(FIREBALL)).toEqual({ kind: 'save', onSave: 'none' });
    activity({ type: 'attack' });
    expect(ruleOf(FIREBALL)).toEqual({ kind: 'attack', onSave: 'none' });
    activity({ type: 'damage' });
    expect(ruleOf(FIREBALL)).toEqual({ kind: 'other', onSave: 'none' });
  });

  test('includes the effects it gives its targets, unless nothing certain can be said of them', () => {
    const effect = (name: string, more: object = {}, profile: object = {}): object => ({
      getEffect: () => ({ uuid: `Item.fireball.ActiveEffect.${name}`, name, ...more }),
      ...profile,
    });
    const effects = [
      effect('Prone'),
      effect('Slowed', {}, { onSave: true, level: { min: null, max: null } }),
      effect('Strong', {}, { level: { min: 5 } }),
      effect('Weak', {}, { level: { max: 4 } }),
      effect('Passive', { transfer: true }),
      effect('Enchanted', { type: 'enchantment' }),
      effect('Own', { flags: { dae: { selfTarget: true } } }),
      effect('Always own', { flags: { dae: { selfTargetAlways: true } } }),
      { getEffect: () => undefined },
      { getEffect: () => Promise.resolve({ uuid: 'Compendium.effect', name: 'Far' }) },
    ];
    activity({ type: 'save', save: { dc: { value: 15 } }, effects });
    expect(ruleOf(FIREBALL)?.effects).toEqual([
      { id: 'Item.fireball.ActiveEffect.Prone', name: 'Prone' },
      { id: 'Item.fireball.ActiveEffect.Slowed', name: 'Slowed', onSave: true },
    ]);
    // Only their own code tells what other types do with them.
    activity({ type: 'check', effects });
    expect(ruleOf(FIREBALL)).not.toHaveProperty('effects');
  });

  test('is unknown once the activity or its item is gone', () => {
    activity({ id: 'other' });
    expect(ruleOf(FIREBALL)).toBeUndefined();
    vi.stubGlobal('fromUuidSync', () => null);
    expect(ruleOf(FIREBALL)).toBeUndefined();
  });

  test('names its types as dnd5e does', () => {
    vi.stubGlobal('CONFIG', { DND5E: { damageTypes: { fire: { label: 'Fire' } } } });
    expect([damageTypeName('fire'), damageTypeName('homebrew')]).toEqual(['fire', 'homebrew']);
    vi.stubGlobal('CONFIG', {});
    expect(damageTypeName('fire')).toBe('fire');
  });
});
