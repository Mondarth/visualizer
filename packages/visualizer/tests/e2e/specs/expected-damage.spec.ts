import { compare } from '../../../../dnd5e/src/module/compare/compare';
import type { DamagePart, Defences } from '../../../../dnd5e/src/module/compare/evidence';
import { expect, test } from '../support/fixtures';
import { joinAs, USERS } from '../support/foundry';

const DAMAGE: DamagePart[][] = [
  [{ amount: 7, type: 'fire', properties: [] }],
  [
    { amount: 9, type: 'slashing', properties: ['mgc'] },
    { amount: 5, type: 'fire', properties: [] },
  ],
  [
    { amount: 3, type: 'fire', properties: [] },
    { amount: 11, type: 'fire', properties: [] },
    { amount: 7, type: 'cold', properties: [] },
  ],
];
const TRAITS: { di?: string[]; dr?: string[]; dv?: string[]; dm?: Record<string, number>; dt?: number }[] = [
  {},
  { di: ['fire'] },
  { dr: ['fire', 'slashing'] },
  { dr: ['ALL'] },
  { dv: ['fire'] },
  { dr: ['fire'], dv: ['fire'] },
  { dm: { fire: -4 } },
  { dm: { fire: 3, slashing: -2 } },
  { dm: { ALL: -4 } },
  { dt: 9 },
];
const CASES = DAMAGE.flatMap(parts =>
  TRAITS.flatMap(traits =>
    [false, true].flatMap(bypassed => [0.5, 1].map(share => ({ parts, traits, bypassed, share }))),
  ),
);

test('the damage expected is what dnd5e works out, where no other module is active', async ({ page }) => {
  await joinAs(page, USERS.gm);
  const theirs = await page.evaluate(async cases => {
    interface Target {
      applyDamage: (damages: object[], options: object) => Promise<unknown>;
    }
    const amounts: number[] = [];
    // Nothing is applied: refusing it is enough to be told how much it would be.
    const hook = Hooks.on('dnd5e.preApplyDamage', (_actor, amount) => {
      amounts.push(amount);
      return false;
    });
    for (const { parts, traits, bypassed, share } of cases) {
      const { di = [], dr = [], dv = [], dm = {}, dt = null } = traits;
      const bypasses = bypassed ? ['mgc'] : [];
      const amount = Object.fromEntries(Object.entries(dm).map(([type, value]) => [type, String(value)]));
      const system = {
        attributes: { hp: { value: 90, max: 90, dt } },
        traits: {
          di: { value: di, bypasses },
          dr: { value: dr, bypasses },
          dv: { value: dv, bypasses },
          dm: { amount, bypasses },
        },
      };
      const actor = new CONFIG.Actor.documentClass({
        name: 'Target',
        type: 'npc' as 'base',
        system: system,
      }) as unknown as Target;
      const damages = parts.map(({ amount: value, type, properties }) => ({
        value,
        type,
        properties: new Set(properties),
      }));
      await actor.applyDamage(damages, { multiplier: share });
    }
    Hooks.off('dnd5e.preApplyDamage', hook);
    return amounts;
  }, CASES);
  expect(theirs).toHaveLength(CASES.length);

  const ours = CASES.map(({ parts, traits, bypassed, share }) => {
    const bypasses = bypassed ? ['mgc'] : [];
    const trait = (types: string[] = []) => ({ types, bypasses });
    const defences: Defences = {
      immunity: trait(traits.di),
      resistance: trait(traits.dr),
      vulnerability: trait(traits.dv),
      modifiers: traits.dm ?? {},
      modifierBypasses: bypasses,
      ...(traits.dt !== undefined && { threshold: traits.dt }),
    };
    const save = { total: share === 1 ? 1 : 20, dc: 15, success: share !== 1 };
    const [, damage] = compare({
      id: 1,
      card: 'card',
      rule: { kind: 'save', dc: 15, onSave: 'half' },
      damage: { roll: parts },
      // Not a result that any order of rounding gives.
      targets: { target: { defences, save, applied: -1 } },
    });
    return damage?.step === 'damage' ? damage.expected : undefined;
  });
  expect(ours).toEqual(theirs);
});
