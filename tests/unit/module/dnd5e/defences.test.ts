import { beforeEach, describe, expect, test, vi } from 'vitest';

import { defencesOf } from '@module/dnd5e/defences';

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
