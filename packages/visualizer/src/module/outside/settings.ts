import type { Ruling } from '@mondarth/visualizer-api';
import { createSubscriber } from 'svelte/reactivity';

import { MODULE_ID } from '@module/lib/constants';
import type { OutsideRules } from './rules';
import { DEFAULT_RULES } from './rules';

/** Changes the rules, for a GM. */
export interface RulesControl {
  set: (changes: Partial<Pick<OutsideRules, 'basis' | 'categories' | 'amount'>>) => void;
  /** Give back what was spent of the limit: to one actor, by UUID, or to everybody. */
  reset: (actor?: string) => void;
  /** Take back a ruling on every item of a kind. */
  removeException: (exception: { type: string; identifier: string }) => void;
}

/** What a GM decides about an item. */
export interface ItemRulings {
  /** On this item alone. Absent, if it is not in an actor's possession. */
  own?: Ruling | undefined;
  /** Whether it can have a ruling of its own. */
  hasOwn: boolean;
  /** On every item of its kind. */
  general?: Ruling | undefined;
}

/** What a GM uses to see and change the rulings on an item. */
export interface ItemRulingControl {
  /** The rulings. Whatever reads them in a Svelte component is told when they change. */
  read: () => ItemRulings;
  setOwn: (ruling: Ruling | undefined) => void;
  setGeneral: (ruling: Ruling | undefined) => void;
}

/** The part of an item that its own ruling is kept in. */
interface Ruled {
  parent: unknown;
  inCompendium: boolean;
  getFlag: (scope: typeof MODULE_ID, key: 'outsideCombat') => Ruling | undefined;
  setFlag: (scope: typeof MODULE_ID, key: 'outsideCombat', value: Ruling) => Promise<unknown>;
  unsetFlag: (scope: typeof MODULE_ID, key: 'outsideCombat') => Promise<unknown>;
}

/** Register the rules. To be called once, during `init`. */
export function registerOutsideRules(): void {
  game.settings.register(MODULE_ID, 'outsideRules', { scope: 'world', config: false, type: Object, default: {} });
}

/**
 * Read the rules.
 * @returns The rules
 */
export const readOutsideRules = (): OutsideRules => ({
  ...DEFAULT_RULES,
  ...game.settings.get(MODULE_ID, 'outsideRules'),
});

const change = (changes: Partial<OutsideRules>): void =>
  void game.settings.set(MODULE_ID, 'outsideRules', { ...readOutsideRules(), ...changes });

/**
 * Find the ruling on a single item.
 * @param item - The item
 * @returns The GM's ruling, if there is one
 */
export const ownRuling = (item: unknown): Ruling | undefined =>
  (item as Ruled | null | undefined)?.getFlag(MODULE_ID, 'outsideCombat');

/**
 * Let a GM change the rules.
 * @returns The control, or `undefined` for a player
 */
export function rulesControl(): RulesControl | undefined {
  if (!game.user?.isGM) return undefined;
  return {
    set: changes => {
      const { basis, grant } = readOutsideRules();
      // What was used under another rule does not count towards a limit.
      const restarts = changes.basis !== undefined && changes.basis !== basis;
      change({ ...changes, ...(restarts && { grant: grant + 1, grants: [] }) });
    },
    reset: actor => {
      const { grant, grants } = readOutsideRules();
      if (actor === undefined) {
        change({ grant: grant + 1, grants: [] });
        return;
      }
      const own = grants.find(known => known.actor === actor)?.grant ?? 0;
      change({ grants: [...grants.filter(known => known.actor !== actor), { actor, grant: own + 1 }] });
    },
    removeException: ({ type, identifier }) => {
      const { exceptions } = readOutsideRules();
      change({ exceptions: exceptions.filter(known => known.type !== type || known.identifier !== identifier) });
    },
  };
}

/**
 * Let a GM decide about an item.
 * @param item - The item
 * @param identifier - What the game system calls it, whatever its name
 * @returns The control, or `undefined` for a player
 */
export function itemRulingControl(item: Item.Implementation, identifier: string): ItemRulingControl | undefined {
  const control = rulesControl();
  if (!control) return undefined;
  const ruled = item as unknown as Ruled;
  const { type, name } = item;
  const subscribe = createSubscriber(update => {
    const hooks = (['createSetting', 'updateSetting', 'updateItem'] as const).map(
      hook => [hook, Hooks.on(hook, update)] as const,
    );
    return () => {
      for (const [hook, id] of hooks) Hooks.off(hook, id);
    };
  });
  return {
    read: () => {
      subscribe();
      const { exceptions } = readOutsideRules();
      return {
        own: ownRuling(item),
        hasOwn: Boolean(ruled.parent) && !ruled.inCompendium,
        general: exceptions.find(known => known.type === type && known.identifier === identifier)?.ruling,
      };
    },
    setOwn: ruling =>
      void (ruling ? ruled.setFlag(MODULE_ID, 'outsideCombat', ruling) : ruled.unsetFlag(MODULE_ID, 'outsideCombat')),
    setGeneral: ruling => {
      if (!ruling) {
        control.removeException({ type, identifier });
        return;
      }
      const { exceptions } = readOutsideRules();
      const others = exceptions.filter(known => known.type !== type || known.identifier !== identifier);
      change({ exceptions: [...others, { type, identifier, name, ruling }] });
    },
  };
}
