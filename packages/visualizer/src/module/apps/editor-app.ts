import { localize } from '@mondarth/visualizer-api';
import { mount } from 'svelte';

import Editor from '@component/Editor.svelte';
import { currentSystem } from '@module/api/systems';
import { knownNow } from '@module/house-rules/known';
import { houseRulesControl } from '@module/house-rules/settings';
import { MODULE_ID } from '@module/lib/constants';
import { LANG } from '@module/lib/localize';
import type { Mount } from './svelte-app';
import { SvelteApp } from './svelte-app';

/** The window where a GM sees all change sets, turns them on and off, and puts them in order. */
export class EditorApp extends SvelteApp {
  static override DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-editor`,
    classes: [MODULE_ID],
    window: {
      title: `${LANG}.Editor.Title`,
      icon: 'fa-solid fa-scale-balanced',
      resizable: true,
      contentClasses: ['standard-form'],
    },
    position: { width: 860, height: 600 },
  };

  protected override prepareContent(): Mount {
    const props = {
      control: houseRulesControl(),
      editions: currentSystem()?.editions ?? [],
      known: knownNow(localize),
    };
    return target => mount(Editor, { target, props });
  }
}

/** Add the window to the module's settings, for GMs. To be called once a game system is loaded. */
export function registerEditorMenu(): void {
  if (!currentSystem()) return;
  game.settings.registerMenu(MODULE_ID, 'editor', {
    name: `${LANG}.Editor.Title`,
    label: `${LANG}.Editor.Open`,
    hint: `${LANG}.Editor.Hint`,
    icon: 'fa-solid fa-scale-balanced',
    type: EditorApp,
    restricted: true,
  });
}
