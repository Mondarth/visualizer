import { createSubscriber } from 'svelte/reactivity';

import { MODULE_ID } from '@module/lib/constants';
import { houseRules5e } from '@module/model/definitions/house-rules-5e';
import type { RuleSet } from '@module/model/rule-sets';

/** What a GM uses to see the sets of house rules, and to turn them on and off. */
export interface HouseRulesControl {
  /** The sets there are for this game system. Whatever reads them in a Svelte component is told when that changes. */
  read: () => { set: RuleSet; isOn: boolean }[];
  turn: (id: string, on: boolean) => void;
}

/** Register which sets are on. To be called once, during `init`. */
export function registerHouseRules(): void {
  // The IDs of the sets, the one that decides first.
  game.settings.register(MODULE_ID, 'houseRules', { scope: 'world', config: false, type: Array, default: [] });
}

const chosen = (): string[] => game.settings.get(MODULE_ID, 'houseRules');
const available = (): RuleSet[] => houseRules5e.filter(({ system }) => system === game.system.id);

/**
 * Find the sets of house rules that are on.
 * @returns The sets, the one that decides first
 */
export const activeRuleSets = (): RuleSet[] => {
  const sets = available();
  return chosen().flatMap(id => sets.find(set => set.id === id) ?? []);
};

/**
 * Let a GM turn house rules on and off.
 * @returns The control
 */
export function houseRulesControl(): HouseRulesControl {
  const subscribe = createSubscriber(update => {
    const hooks = (['createSetting', 'updateSetting'] as const).map(hook => [hook, Hooks.on(hook, update)] as const);
    return () => {
      for (const [hook, id] of hooks) Hooks.off(hook, id);
    };
  });
  return {
    read: () => {
      subscribe();
      const on = chosen();
      return available().map(set => ({ set, isOn: on.includes(set.id) }));
    },
    turn: (id, on) => {
      const others = chosen().filter(known => known !== id);
      void game.settings.set(MODULE_ID, 'houseRules', on ? [...others, id] : others);
    },
  };
}
