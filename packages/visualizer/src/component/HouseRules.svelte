<script lang="ts">
  import type { Change, Localize, MachineDefinition, Transition } from '@mondarth/visualizer-api';
  import { budgetIn } from '@mondarth/visualizer-api';
  import type { HouseRulesControl } from '@module/house-rules/settings';
  import { LANG } from '@module/lib/localize';
  import { createDescriber, describeTransition } from '@module/diagram/describe';
  import { rulesOf } from '@module/model/rules';
  import { vocabularyOf } from '@module/model/vocabulary';

  interface Props {
    control: HouseRulesControl;
    /** The charts that a set can change. */
    charts: readonly MachineDefinition[];
    text: Localize;
  }

  const { control, charts, text }: Props = $props();

  // As it is without homebrew, which says what there would be otherwise.
  const terms = $derived(vocabularyOf(charts[0]?.ruleset, 'expected'));
  const rules = $derived(rulesOf(charts[0]?.ruleset ?? '', 'expected'));

  const sets = $derived(control.read());

  /**
   * Say which transition a set adds to a chart.
   * @param change - The change
   * @param change.chart - The ID of the chart
   * @param change.id - That of the transition
   * @param change.value - The transition
   * @returns Where it leads
   */
  function describeAdded({ chart: id, id: transition, value }: Change): string {
    const chart = charts.find(known => known.id === id);
    const added = { ...value, id: transition } as Transition;
    const named = (node: string): string => text(chart?.nodes.find(known => known.id === node)?.label ?? node);
    return text(`${LANG}.HouseRules.Leads`, {
      chart: text(chart?.label ?? id ?? ''),
      from: named(added.from),
      to: named(added.to),
      when: describeTransition(added, createDescriber(charts, text)),
    });
  }

  /**
   * Say what a change does.
   * @param change - The change
   * @returns What there is, and what there was
   */
  function describe(change: Change): string {
    const { table, id, do: how, value = {} } = change;
    if (table === 'transitions' && how === 'add') return describeAdded(change);
    const budget = table === 'budgets' && terms ? budgetIn(terms, id) : undefined;
    if (budget && 'amount' in value) {
      const data = { what: text(budget.plural), amount: `${value.amount as number}`, usual: `${budget.amount}` };
      return text(`${LANG}.HouseRules.Amount`, data);
    }
    const known = table === 'rules' ? rules.find(rule => rule.id === id)?.label : budget?.label;
    const what = text('label' in value ? (value.label as string) : (known ?? id));
    return how === 'add' ? what : text(`${LANG}.HouseRules.${how === 'change' ? 'Changed' : 'Removed'}`, { what });
  }
</script>

<p>{text(`${LANG}.HouseRules.Hint`)}</p>
<div class="sets">
  {#each sets as { set, isOn } (set.id)}
    <section>
      <label>
        <input
          type="checkbox"
          checked={isOn}
          onchange={({ currentTarget }) => {
            control.turn(set.id, currentTarget.checked);
          }} />
        <strong>{text(set.label)}</strong>
      </label>
      <p>{text(set.hint)}</p>
      <ul aria-label={text(`${LANG}.HouseRules.Changes`)}>
        {#each set.changes as change (`${change.table} ${change.id}`)}
          <li>{describe(change)}</li>
        {/each}
      </ul>
    </section>
  {/each}
</div>

<style>
  /* Only the sets scroll, as there can be many. */
  .sets {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 0.5rem;
    min-height: 0;
    overflow-y: auto;
  }

  section {
    flex: none;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--color-border, currentcolor);
    border-radius: 6px;
  }

  label {
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }

  p {
    flex: none;
  }

  p,
  ul {
    margin: 0.25rem 0 0;
  }
</style>
