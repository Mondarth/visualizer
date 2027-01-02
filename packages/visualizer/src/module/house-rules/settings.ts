import type { RuleSet } from '@mondarth/visualizer-api';
import { createSubscriber } from 'svelte/reactivity';

import { applySets, currentSystem } from '@module/api/systems';
import { MODULE_ID } from '@module/lib/constants';
import type { ChosenSet } from './chosen';
import { chosenSets, idOfChosen } from './chosen';
import { setsOnPages } from './pages';

/** A change set that a GM can turn on, or that is on. */
export interface SetChoice {
  /** The set. For one on a page, as the page has it now. */
  set: RuleSet;
  isOn: boolean;
  /** What the module is called that it comes with, if it comes with one. */
  comesWith?: string;
  /** What the journal is called that it is in, if it is in one. */
  journal?: string;
  /** What is different about one that is on: its page was changed since then, or is gone. */
  state?: 'changed' | 'lost';
}

/** What a GM uses to see the change sets, and to turn them on and off. */
export interface HouseRulesControl {
  /** The sets there are for this game system: those that are on first, in the order in which they decide. Whatever reads them in a Svelte component is told when that changes. */
  read: () => SetChoice[];
  turn: (id: string, on: boolean) => void;
  /** Have play go by what the page of a set says now. */
  apply: (id: string) => void;
  /** Have two sets that are on change places, and so which of them decides first. */
  swap: (id: string, other: string) => void;
}

/** Register which sets are on. To be called once, during `init`. */
export function registerHouseRules(): void {
  // The one that decides first comes first.
  game.settings.register(MODULE_ID, 'houseRules', {
    scope: 'world',
    config: false,
    type: Array,
    default: [],
    onChange: applySets,
  });
}

const HOOKS = [
  'createSetting',
  'updateSetting',
  // The pages of a journal that is made or deleted are not told of one by one.
  'createJournalEntry',
  'updateJournalEntry',
  'deleteJournalEntry',
  'createJournalEntryPage',
  'updateJournalEntryPage',
  'deleteJournalEntryPage',
] as const;

/**
 * Find all sets that there are: those that come with the game system's module, those on pages, and those whose page is gone.
 * @returns The sets, those that are on first
 */
function findSets(): SetChoice[] {
  const chosen = new Map(chosenSets().map(one => [idOfChosen(one), one]));
  const own = (currentSystem()?.sets ?? []).map((set): SetChoice => ({
    set,
    isOn: chosen.has(set.id),
    comesWith: game.modules.get(set.source)?.title ?? set.source,
  }));
  const onPages = setsOnPages().map(({ set, journal }): SetChoice => {
    const applied = chosen.get(set.id);
    const isChanged = applied !== undefined && JSON.stringify(applied) !== JSON.stringify(set);
    return { set, isOn: applied !== undefined, journal, ...(isChanged && { state: 'changed' }) };
  });
  const pages = new Set(onPages.map(({ set }) => set.id));
  const lost = [...chosen.values()].flatMap((one): SetChoice[] =>
    typeof one === 'string' || pages.has(one.id) ? [] : [{ set: one, isOn: true, state: 'lost' }],
  );
  const order = [...chosen.keys()];
  const placeOf = ({ set, isOn }: SetChoice): number => (isOn ? order.indexOf(set.id) : order.length);
  return [...onPages, ...lost, ...own].sort((one, other) => placeOf(one) - placeOf(other));
}

const save = (sets: ChosenSet[]): void => void game.settings.set(MODULE_ID, 'houseRules', sets);

/**
 * Find what is kept of a set that is turned on.
 * @param id - Its ID
 * @returns A copy, if it is on a page
 */
const keptOf = (id: string): ChosenSet => setsOnPages().find(({ set }) => set.id === id)?.set ?? id;

/**
 * Let a GM turn change sets on and off.
 * @returns The control
 */
export function houseRulesControl(): HouseRulesControl {
  const subscribe = createSubscriber(update => {
    const hooks = HOOKS.map(hook => [hook, Hooks.on(hook, update)] as const);
    return () => {
      for (const [hook, id] of hooks) Hooks.off(hook, id);
    };
  });
  return {
    read: () => {
      subscribe();
      return findSets();
    },
    turn: (id, on) => {
      const others = chosenSets().filter(known => idOfChosen(known) !== id);
      save(on ? [...others, keptOf(id)] : others);
    },
    // In the same place, as the order decides.
    apply: id => {
      save(chosenSets().map(known => (idOfChosen(known) === id ? keptOf(id) : known)));
    },
    swap: (id, other) => {
      const sets = chosenSets();
      const [one, two] = [id, other].map(wanted => sets.find(known => idOfChosen(known) === wanted));
      if (one === undefined || two === undefined) return;
      save(sets.map(known => (known === one ? two : known === two ? one : known)));
    },
  };
}
