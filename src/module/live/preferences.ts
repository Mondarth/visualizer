import { createSubscriber } from 'svelte/reactivity';

import { MODULE_ID } from '@module/lib/constants';
import { LANG } from '@module/lib/localize';

/** How a user wants the diagrams of the turns window to behave. */
export interface TurnPreferences {
  /** Show only the part of the turn that something is being used in, for as long as that takes. */
  focusOnAction: boolean;
  /** Leave the diagrams where the user scrolled them, instead of keeping the most recent state in view. */
  doNotFollow: boolean;
  /** Leave out the parts of a turn that the combatant cannot use. */
  hideInaccessible: boolean;
}

/** Reads and changes the preferences. */
export interface PreferenceStore {
  /** The preferences. Whatever reads them in a Svelte component is told when they change. */
  read: () => TurnPreferences;
  set: (name: keyof TurnPreferences, value: boolean) => void;
}

/** Each preference, and what it is until the user chooses. */
const DEFAULTS = { focusOnAction: false, doNotFollow: false, hideInaccessible: true } as const;

/** The names of the preferences, in the order they are shown in. */
export const PREFERENCES = ['focusOnAction', 'doNotFollow', 'hideInaccessible'] as const;

/**
 * Register the preferences as settings, each user's own.
 * @returns The preferences
 */
export function registerPreferences(): PreferenceStore {
  const listeners = new Set<() => void>();
  for (const name of PREFERENCES) {
    game.settings.register(MODULE_ID, name, {
      name: `${LANG}.Setting.${name}.Name`,
      hint: `${LANG}.Setting.${name}.Hint`,
      scope: 'user',
      config: true,
      type: Boolean,
      default: DEFAULTS[name],
      onChange: () => {
        for (const listener of listeners) listener();
      },
    });
  }
  const subscribe = createSubscriber(update => {
    listeners.add(update);
    return () => listeners.delete(update);
  });
  return {
    read: () => {
      subscribe();
      return {
        focusOnAction: game.settings.get(MODULE_ID, 'focusOnAction'),
        doNotFollow: game.settings.get(MODULE_ID, 'doNotFollow'),
        hideInaccessible: game.settings.get(MODULE_ID, 'hideInaccessible'),
      };
    },
    set: (name, value) => void game.settings.set(MODULE_ID, name, value),
  };
}
