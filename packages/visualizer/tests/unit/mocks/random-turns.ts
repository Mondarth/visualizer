import type { RecordedUse } from '@mondarth/visualizer-api';
import type { TurnInput } from '@module/dnd5e/turn-state';
import type { MultiattackPlan } from '@module/dnd5e/multiattack';
import { UNKNOWN_MULTIATTACK } from '@module/dnd5e/multiattack';
import { createAttack, createUse } from './live';

/** What a combatant is known to have done, made up. */
export type RandomTurn = TurnInput;

const WEAPONS = [
  { weapon: 'halberd', baseItem: 'halberd', properties: ['hvy', 'rch', 'two'], mastery: 'cleave' },
  { weapon: 'sword', baseItem: 'shortsword', properties: ['lgt'], mastery: 'vex' },
  { weapon: 'dagger', baseItem: 'dagger', properties: ['lgt'], mastery: 'nick' },
  { weapon: 'mace', baseItem: 'mace', properties: [], mastery: 'sap' },
];
const FEATURES = ['extra-attack', 'dual-wielder', 'polearm-master', 'great-weapon-master', 'action-surge'];

/**
 * Create a source of numbers that seem random, but are the same each time.
 * @param seed - Where to begin
 * @returns Gives a whole number below the one it is given
 */
function randomFrom(seed: number): (below: number) => number {
  let state = seed;
  return below => {
    state = (state * 48271) % 2147483647;
    return state % below;
  };
}

/**
 * Make up turns.
 * @param count - How many
 * @param seed - Decides which
 * @returns The turns
 */
export function randomTurns(count: number, seed: number): RandomTurn[] {
  const random = randomFrom(seed);
  const pick = <T>(...list: [T, ...T[]]): T => list[random(list.length)] ?? list[0];
  const oneIn = (chances: number): boolean => random(chances) === 0;

  return Array.from({ length: count }, () => {
    const features = new Set(FEATURES.filter(() => oneIn(3)));
    const current = !oneIn(8);
    const elsewhere = { turn: { round: 1, combatant: 'bear' } };
    const uses = Array.from({ length: random(5) }, (_use, position): RecordedUse => {
      const id = `use-${String(position)}`;
      // Others only have their turns after its own.
      const when = current || position < 2 ? { id } : { id, ...elsewhere };
      const kind = random(10);
      if (kind < 6) {
        const { weapon, ...data } = pick(...(WEAPONS as [(typeof WEAPONS)[number]]));
        const attack = createAttack(oneIn(20) ? { ...when, activation: 'legendary' } : when, {
          weapon,
          ...data,
          target: pick('one', 'other'),
          hit: pick<boolean | undefined>(true, true, false, false, undefined),
          critical: oneIn(6),
          activation: oneIn(12) ? 'bonus' : 'action',
        });
        if (oneIn(15) && attack.attack) attack.attack.recorded = pick('nick', 'cleave', 'polearm-master');
        return attack;
      }
      if (kind === 6) return createUse({ ...when, spellSlot: oneIn(3) });
      if (kind === 7) return createUse({ ...when, activation: 'bonus', spellSlot: oneIn(3) });
      if (kind === 8) return createUse({ ...when, activation: pick('reaction', 'special', 'minute') });
      return features.has('action-surge')
        ? createUse({ ...when, activation: null, identifier: 'action-surge' })
        : createAttack({ ...when, kind: 'begun' });
    });
    return {
      uses,
      features,
      current,
      incapacitated: oneIn(8),
      casting: { costs: new Set([pick('action', 'bonusAction', 'reaction')] as const), slotsLeft: !oneIn(4) },
      continued: oneIn(20) ? 'action' : undefined,
      recorded: {
        ...(oneIn(12) && { action: 1 }),
        ...(oneIn(12) && { bonusAction: 1 }),
        ...(oneIn(12) && { reaction: 1 }),
      },
      ...(oneIn(4) && { capabilities: new Set(['bonus-action', 'light-weapons', 'nick', 'spell-slots'] as const) }),
    };
  });
}

const item = (id: string): MultiattackPlan['routines'][number]['pools'][number]['items'] => [{ name: id, ids: [id] }];
const [HALBERD, SWORD, DAGGER, BREATH] = ['halberd', 'sword', 'dagger', 'breath'].map(item);
const PLANS: MultiattackPlan[] = [
  { routines: [{ pools: [{ count: 2, items: HALBERD ?? [] }], replacements: [] }] },
  { routines: [{ pools: [{ count: 3 }], replacements: [{ items: BREATH ?? [], cost: 1, times: 1 }] }] },
  // One attack fits both pools, and the breath takes from either or both.
  {
    routines: [
      {
        pools: [{ count: 1, items: SWORD ?? [] }, { count: 2 }],
        replacements: [{ items: BREATH ?? [], cost: 2, times: 1 }],
      },
    ],
  },
  {
    routines: [
      { pools: [{ count: 2, items: SWORD ?? [] }], replacements: [] },
      {
        pools: [
          { count: 1, items: SWORD ?? [] },
          { count: 1, items: DAGGER ?? [], optional: true },
        ],
        replacements: [],
      },
      { pools: [{ count: 2, items: BREATH ?? [] }], replacements: [] },
    ],
  },
  UNKNOWN_MULTIATTACK,
];

/**
 * Make up turns of monsters, which have a Multiattack and no features.
 * @param count - How many
 * @param seed - Decides which
 * @returns The turns
 */
export function randomMultiattacks(count: number, seed: number): RandomTurn[] {
  const random = randomFrom(seed);
  return randomTurns(count, seed).map(turn => {
    const uses = turn.uses.map(use => {
      const breath = { ...use, activity: { item: 'Actor.dragon.Item.breath', id: 'use' } };
      if (use.attack && use.activation === 'action') {
        const { data } = use.attack;
        return { ...use, activation: String(data['activation']), attack: { data } };
      }
      return use.kind === 'use' && random(2) === 0 ? breath : use;
    });
    const opener = createUse({ id: 'opener', identifier: 'multiattack' });
    return {
      ...turn,
      features: new Set<string>(),
      multiattack: PLANS[random(PLANS.length)],
      uses: random(2) === 0 ? [opener, ...uses.filter(({ identifier }) => identifier !== 'action-surge')] : uses,
    };
  });
}
