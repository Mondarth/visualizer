import { mount } from 'svelte';

import ActivityDiagram from '@component/ActivityDiagram.svelte';
import { accessControl, canView } from '@module/access/access';
import { healingBy, houseHealingOf } from '@module/dnd5e/healing';
import { holdsCasting } from '@module/dnd5e/hold-casting';
import { longActionsOf } from '@module/dnd5e/long-action';
import { multiattackIn } from '@module/dnd5e/read-multiattack';
import { translateActivity } from '@module/dnd5e/translate-activity';
import type { Dnd5eActivity, Dnd5eItem } from '@module/dnd5e/types';
import { activeRuleSets } from '@module/house-rules/settings';
import { MODULE_ID } from '@module/lib/constants';
import { LANG, localize } from '@module/lib/localize';
import type { MachineDefinition } from '@module/model/definition';
import { multiattackChart } from '@module/model/definitions/multiattack';
import type { Budget } from '@module/model/definitions/vocabulary-5e';
import { budgetFor, dnd5e2024 } from '@module/model/definitions/vocabulary-5e';
import { usesUnder } from '@module/model/rule-sets';
import { budgetIn } from '@module/model/vocabulary';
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
    const describe = (activity: Dnd5eActivity, damages?: Dnd5eActivity['labels']['damages']) =>
      translateActivity(activity, {
        ruleset,
        text: localize,
        long: longActionsOf(activity),
        held: holdsCasting(),
        damages,
      });
    const translated = await Promise.all(
      used.map(async activity => {
        const house = houseHealingOf(activity, this.#item);
        const { uuid: id, name } = activity;
        if (!house?.paid) return { id, name, machines: await describe(activity) };
        const note = localize(`${LANG}.HouseRules.Applies`, { set: localize(house.set) });
        return { id, name, machines: await describe(activity, healingBy(activity, house.formula)), note };
      }),
    );
    translated.push(...(await this.#otherUses(used, describe)));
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

  /**
   * Describe the ways to use the item that house rules add, and that none of its activities is for.
   * @param activities - Its activities
   * @param describe - Makes the machines of one
   * @returns The ways
   */
  async #otherUses(
    activities: Dnd5eActivity[],
    describe: (activity: Dnd5eActivity, damages?: Dnd5eActivity['labels']['damages']) => Promise<MachineDefinition[]>,
  ): Promise<{ id: string; name: string; machines: MachineDefinition[]; note: string }[]> {
    const costOf = ({ activation }: Dnd5eActivity): Budget | undefined => budgetFor(activation?.type);
    const healing = activities.filter(({ type }) => type === 'heal');
    const [first] = healing;
    if (!first) return [];
    const uses = usesUnder(activeRuleSets(), this.#item.system.identifier ?? '');
    const missing = uses.filter(({ cost }) => !healing.some(activity => costOf(activity) === cost));
    return Promise.all(
      missing.map(async ({ cost, set }) => {
        const label = localize(budgetIn(dnd5e2024, cost)?.label ?? cost);
        const house = houseHealingOf({ type: 'heal', activation: { type: cost } }, this.#item);
        return {
          id: `${first.uuid}.${cost}`,
          name: localize(`${LANG}.HouseRules.Use`, { name: first.name, cost: label }),
          machines: await describe(first, house?.paid ? healingBy(first, house.formula) : undefined),
          note: localize(`${LANG}.HouseRules.Missing`, { set: localize(set.label), cost: label }),
        };
      }),
    );
  }
}
