import { localize } from '@mondarth/visualizer-api';
import { mount } from 'svelte';

import ActivityDiagram from '@component/ActivityDiagram.svelte';
import { accessControl, canView } from '@module/access/access';
import { currentSystem } from '@module/api/systems';
import { MODULE_ID } from '@module/lib/constants';
import { LANG } from '@module/lib/localize';
import { itemRulingControl } from '@module/outside/settings';
import type { Mount } from './svelte-app';
import { SvelteApp } from './svelte-app';

/** A window with the state diagrams of an item's activities. Read-only, and drawn afresh each time it is rendered. */
export class ActivityDiagramApp extends SvelteApp {
  static override DEFAULT_OPTIONS = {
    classes: [MODULE_ID],
    window: { icon: 'fa-solid fa-diagram-project', resizable: true, contentClasses: ['standard-form'] },
    position: { width: 720, height: 800 },
  };

  readonly #item: Item.Implementation;

  /**
   * Create the window for an item. There is one per item: rendering a second replaces the first.
   * @param item - The item
   */
  constructor(item: Item.Implementation) {
    super({ id: `${MODULE_ID}-activity-${(item.uuid ?? '').replaceAll('.', '-')}` });
    this.#item = item;
  }

  override get title(): string {
    return localize(`${LANG}.Diagram.Title`, { name: this.#item.name });
  }

  /**
   * Whether the current user may see it. A GM can take that back while it is open.
   * @returns Whether they may
   */
  get isViewable(): boolean {
    return canView(this.#item);
  }

  protected override async prepareContent(): Promise<Mount> {
    const readers = currentSystem()?.documents;
    const activities = (await readers?.chartsOf(this.#item)) ?? [];
    const identifier = readers?.identifierOf(this.#item) ?? '';
    return target =>
      mount(ActivityDiagram, {
        target,
        props: {
          activities,
          access: accessControl(this.#item),
          ruling: itemRulingControl(this.#item, identifier),
          text: localize,
        },
      });
  }
}
