import { mount } from 'svelte';

import ActivityDiagram from '@component/ActivityDiagram.svelte';
import { accessControl, canView } from '@module/access/access';
import { holdsCasting } from '@module/dnd5e/hold-casting';
import { longActionsOf } from '@module/dnd5e/long-action';
import { multiattackIn } from '@module/dnd5e/read-multiattack';
import { translateActivity } from '@module/dnd5e/translate-activity';
import type { Dnd5eItem } from '@module/dnd5e/types';
import { MODULE_ID } from '@module/lib/constants';
import { LANG, localize } from '@module/lib/localize';
import { multiattackChart } from '@module/model/definitions/multiattack';
import { UNKNOWN_MULTIATTACK } from '@module/model/multiattack';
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

  readonly #item: Dnd5eItem;

  /**
   * Create the window for an item. There is one per item: rendering a second replaces the first.
   * @param item - The item
   */
  constructor(item: Dnd5eItem) {
    super({ id: `${MODULE_ID}-activity-${item.uuid.replaceAll('.', '-')}` });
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
    const ruleset = this.#item.system.source?.rules === '2014' ? '2014' : '2024';
    const plan = multiattackIn(this.#item);
    // Of a Multiattack, dnd5e only knows that it is used. What it allows is read from its description.
    const multiattack = plan && {
      id: this.#item.uuid,
      name: this.#item.name,
      machines: [multiattackChart(plan, localize)],
      ...(plan === UNKNOWN_MULTIATTACK && { note: localize(`${LANG}.Diagram.UnreadMultiattack`) }),
    };
    const used = [...(this.#item.system.activities ?? [])].filter(({ type }) => !plan || type !== 'utility');
    const translated = await Promise.all(
      used.map(async activity => ({
        id: activity.uuid,
        name: activity.name,
        machines: await translateActivity(activity, {
          ruleset,
          text: localize,
          long: longActionsOf(activity),
          held: holdsCasting(),
        }),
      })),
    );
    const activities = [...(multiattack ? [multiattack] : []), ...translated];
    return target =>
      mount(ActivityDiagram, {
        target,
        props: {
          activities,
          access: accessControl(this.#item),
          ruling: itemRulingControl(this.#item),
          text: localize,
        },
      });
  }
}
