import { localize } from '@mondarth/visualizer-api';
import { mount } from 'svelte';

import LiveTurnsView from '@component/LiveTurns.svelte';
import { MODULE_ID } from '@module/lib/constants';
import { LANG } from '@module/lib/localize';
import type { Differences } from '@module/compare/differences';
import type { LiveTurns } from '@module/live/live-turns';
import type { PreferenceStore } from '@module/live/preferences';
import { HouseRulesApp } from './house-rules-app';
import type { Mount } from './svelte-app';
import { SvelteApp } from './svelte-app';

/** The window that follows the turns of the current combat. It updates itself. */
export class LiveTurnsApp extends SvelteApp {
  static override DEFAULT_OPTIONS = {
    id: `${MODULE_ID}-turns`,
    classes: [MODULE_ID],
    window: {
      title: `${LANG}.Live.Title`,
      icon: 'fa-solid fa-hourglass-half',
      resizable: true,
      contentClasses: ['standard-form'],
    },
    position: { width: 640, height: 760 },
  };

  readonly #live: LiveTurns;
  readonly #preferences: PreferenceStore;
  readonly #differences: Differences;

  /**
   * Create the window. There is one: rendering a second replaces the first.
   * @param live - What to show
   * @param preferences - How the user wants it shown
   * @param differences - What was unexpected, for a GM
   */
  constructor(live: LiveTurns, preferences: PreferenceStore, differences: Differences) {
    super();
    this.#live = live;
    this.#preferences = preferences;
    this.#differences = differences;
  }

  protected override async _onFirstRender(...rendered: Parameters<SvelteApp['_onFirstRender']>): Promise<void> {
    await super._onFirstRender(...rendered);
    this._createContextMenu(
      () => [
        {
          label: `${LANG}.Live.HideChart`,
          icon: 'fa-solid fa-eye-slash',
          onClick: (_event, target) => {
            const { actor } = target.closest<HTMLElement>('[data-actor]')?.dataset ?? {};
            const { chart } = target.dataset;
            if (actor && chart) this.#preferences.setHidden(actor, chart, true);
          },
        },
      ],
      '[data-chart]',
      { fixed: true, jQuery: false },
    );
  }

  protected override prepareContent(): Mount {
    return target =>
      mount(LiveTurnsView, {
        target,
        props: {
          live: this.#live,
          preferences: this.#preferences,
          differences: this.#differences,
          onhouserules: game.user?.isGM ? () => void new HouseRulesApp().render({ force: true }) : undefined,
          text: localize,
        },
      });
  }
}
