import { localize } from '@mondarth/visualizer-api';
import { currentSystem } from '@module/api/systems';
import { mount } from 'svelte';

import HouseRules from '@component/HouseRules.svelte';
import { houseRulesControl } from '@module/house-rules/settings';
import { MODULE_ID } from '@module/lib/constants';
import { LANG } from '@module/lib/localize';
import type { Mount } from './svelte-app';
import { SvelteApp } from './svelte-app';

/** The window where a GM turns change sets on and off. */
export class HouseRulesApp extends SvelteApp {
  static override DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-house-rules`,
    classes: [MODULE_ID],
    window: {
      title: `${LANG}.HouseRules.Title`,
      icon: 'fa-solid fa-scale-balanced',
      resizable: true,
      contentClasses: ['standard-form'],
    },
    position: { width: 480, height: 420 },
  };

  protected override prepareContent(): Mount {
    const control = houseRulesControl();
    const charts = currentSystem()?.turns.charts ?? [];
    return target => mount(HouseRules, { target, props: { control, charts, text: localize } });
  }
}

/** Add the window to the module's settings, for GMs. To be called once a game system is loaded. */
export function registerHouseRulesMenu(): void {
  if (!currentSystem()) return;
  game.settings.registerMenu(MODULE_ID, 'houseRulesMenu', {
    name: `${LANG}.HouseRules.Title`,
    label: `${LANG}.HouseRules.Open`,
    hint: `${LANG}.HouseRules.Hint`,
    icon: 'fa-solid fa-scale-balanced',
    type: HouseRulesApp,
    restricted: true,
  });
}
