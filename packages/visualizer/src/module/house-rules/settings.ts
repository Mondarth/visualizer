import type { RuleSet } from '@mondarth/visualizer-api';
import { createSubscriber } from 'svelte/reactivity';

import { applySets, currentSystem } from '@module/api/systems';
import { MODULE_ID } from '@module/lib/constants';
import { chosenSets } from './chosen';

/** What a GM uses to see the change sets, and to turn them on and off. */
export interface HouseRulesControl {
  /** The sets there are for this game system. Whatever reads them in a Svelte component is told when that changes. */
  read: () => { set: RuleSet; isOn: boolean }[];
  turn: (id: string, on: boolean) => void;
}

/** Register which sets are on. To be called once, during `init`. */
export function registerHouseRules(): void {
  // The IDs of the sets, the one that decides first.
  game.settings.register(MODULE_ID, 'houseRules', {
    scope: 'world',
    config: false,
    type: Array,
    default: [],
    onChange: applySets,
  });
}

const available = (): readonly RuleSet[] => currentSystem()?.sets ?? [];

/**
 * Let a GM turn change sets on and off.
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
      const on = chosenSets();
      return available().map(set => ({ set, isOn: on.includes(set.id) }));
    },
    turn: (id, on) => {
      const others = chosenSets().filter(known => known !== id);
      void game.settings.set(MODULE_ID, 'houseRules', on ? [...others, id] : others);
    },
  };
}
