import { createSubscriber } from 'svelte/reactivity';

import { MODULE_ID } from '@module/lib/constants';
import { LANG } from '@module/lib/localize';

/**
 * What the turns window can show: the turns as a whole, of the turn only the part that something is being used in for as long as
 * that takes, or only what is being used and what lasts.
 */
export const VIEWS = ['turns', 'part', 'activity'] as const;
export type View = (typeof VIEWS)[number];

/** How a user wants the diagrams of the turns window to behave. */
export interface TurnPreferences {
  show: View;
  /** Leave the diagrams where the user scrolled them, instead of keeping the most recent state in view. */
  doNotFollow: boolean;
  /** Leave out the parts of a turn that the combatant cannot use. */
  hideInaccessible: boolean;
  /** Mark the states where something else happened than expected. Only a GM is shown them. */
  markDifferences: boolean;
  /** For how many seconds the diagram of what was used stays once it is over. At 0, until the user dismisses it. */
  holdTime: number;
  /** The charts that the user hid, by actor. Tokens of one actor share them. */
  hiddenCharts: Readonly<Record<string, readonly string[]>>;
}

/** Reads and changes the preferences. */
export interface PreferenceStore {
  /** The preferences. Whatever reads them in a Svelte component is told when they change. */
  read: () => TurnPreferences;
  set: (name: (typeof PREFERENCES)[number], value: boolean) => void;
  setShow: (view: View) => void;
  setHoldTime: (seconds: number) => void;
  /** Hide a chart of an actor, or show it again. */
  setHidden: (actor: string, chart: string, hidden: boolean) => void;
}

/** Each preference that is switched on or off, and what it is until the user chooses. */
const DEFAULTS = { doNotFollow: false, hideInaccessible: true, markDifferences: true } as const;

/** How long what was used can be held, in seconds. */
export const HOLD_TIME = { min: 0, max: 60, step: 1, initial: 3 } as const;

/** The names of the preferences that are switched on or off, in the order they are shown in. */
export const PREFERENCES = ['doNotFollow', 'hideInaccessible', 'markDifferences'] as const;

/** What `show` took the place of. Only read to carry a user's choice over. */
const FORMER = ['focusOnAction', 'trackActivity'] as const;

/**
 * Carry over what the user chose before `show` took the place of two settings. To be called when the game is ready. The former settings
 * are cleared, so it happens once.
 */
export async function carryOverPreferences(): Promise<void> {
  const [focused, tracked] = FORMER.map(name => game.settings.get(MODULE_ID, name));
  if (!focused && !tracked) return;
  // Focusing had no effect while activity was tracked.
  await game.settings.set(MODULE_ID, 'show', tracked ? 'activity' : 'part');
  for (const name of FORMER) await game.settings.set(MODULE_ID, name, false);
}

/**
 * Register the preferences as settings, each user's own.
 * @returns The preferences
 */
export function registerPreferences(): PreferenceStore {
  const listeners = new Set<() => void>();
  const changed = (): void => {
    for (const listener of listeners) listener();
  };
  game.settings.register(MODULE_ID, 'show', {
    name: `${LANG}.Setting.show.Name`,
    hint: `${LANG}.Setting.show.Hint`,
    scope: 'user',
    config: true,
    type: String,
    choices: Object.fromEntries(VIEWS.map(view => [view, `${LANG}.Setting.show.Choice.${view}`])),
    default: 'turns',
    onChange: changed,
  });
  for (const name of FORMER) {
    game.settings.register(MODULE_ID, name, { scope: 'user', config: false, type: Boolean, default: false });
  }
  for (const name of PREFERENCES) {
    game.settings.register(MODULE_ID, name, {
      name: `${LANG}.Setting.${name}.Name`,
      hint: `${LANG}.Setting.${name}.Hint`,
      scope: 'user',
      // The settings cannot be told yet whether the user is a GM. The Turns window can.
      config: name !== 'markDifferences',
      type: Boolean,
      default: DEFAULTS[name],
      onChange: changed,
    });
  }
  const { initial, ...range } = HOLD_TIME;
  game.settings.register(MODULE_ID, 'holdTime', {
    name: `${LANG}.Setting.holdTime.Name`,
    hint: `${LANG}.Setting.holdTime.Hint`,
    scope: 'user',
    config: true,
    type: Number,
    range,
    default: initial,
    onChange: changed,
  });
  // Changed from the charts themselves, so it is not among the settings to choose from.
  game.settings.register(MODULE_ID, 'hiddenCharts', {
    scope: 'user',
    config: false,
    type: Object,
    default: {},
    onChange: changed,
  });
  const subscribe = createSubscriber(update => {
    listeners.add(update);
    return () => listeners.delete(update);
  });
  return {
    read: () => {
      subscribe();
      return {
        show: game.settings.get(MODULE_ID, 'show'),
        doNotFollow: game.settings.get(MODULE_ID, 'doNotFollow'),
        hideInaccessible: game.settings.get(MODULE_ID, 'hideInaccessible'),
        markDifferences: game.settings.get(MODULE_ID, 'markDifferences'),
        holdTime: game.settings.get(MODULE_ID, 'holdTime'),
        hiddenCharts: game.settings.get(MODULE_ID, 'hiddenCharts'),
      };
    },
    set: (name, value) => void game.settings.set(MODULE_ID, name, value),
    setShow: view => void game.settings.set(MODULE_ID, 'show', view),
    setHoldTime: seconds => void game.settings.set(MODULE_ID, 'holdTime', seconds),
    setHidden: (actor, chart, hidden) => {
      const { [actor]: known = [], ...others } = game.settings.get(MODULE_ID, 'hiddenCharts');
      const charts = known.filter(id => id !== chart);
      if (hidden) charts.push(chart);
      void game.settings.set(MODULE_ID, 'hiddenCharts', {
        ...others,
        ...(charts.length > 0 && { [actor]: charts }),
      });
    },
  };
}
