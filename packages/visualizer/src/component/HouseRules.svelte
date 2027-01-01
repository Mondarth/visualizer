<script lang="ts">
  import type { HouseRulesControl } from '@module/house-rules/settings';
  import type { Localize } from '@module/lib/localize';
  import { LANG } from '@module/lib/localize';
  import type { MachineDefinition } from '@module/model/definition';
  import type { RuleChange } from '@module/model/rule-sets';
  import { createDescriber, describeTransition } from '@module/diagram/describe';
  import { describeFormula } from '@module/diagram/describe-formula';
  import { parseFormula } from '@module/model/formula';
  import { budgetIn, vocabularyOf } from '@module/model/vocabulary';

  interface Props {
    control: HouseRulesControl;
    /** The charts that a set can change. */
    charts: readonly MachineDefinition[];
    text: Localize;
  }

  const { control, charts, text }: Props = $props();

  const terms = $derived(vocabularyOf(charts[0]?.ruleset));
  const budgetOf = (id: string) => terms && budgetIn(terms, id);

  const sets = $derived(control.read());

  /**
   * Say what a change does.
   * @param change - The change
   * @returns What there is, and what there was
   */
  function describe(change: RuleChange): string {
    if (change.table === 'transitions') {
      const chart = charts.find(({ id }) => id === change.chart);
      const named = (id: string): string => text(chart?.nodes.find(node => node.id === id)?.label ?? id);
      const { from, to } = change.transition;
      return text(`${LANG}.HouseRules.Leads`, {
        chart: text(chart?.label ?? change.chart),
        from: named(from),
        to: named(to),
        when: describeTransition(change.transition, createDescriber(charts, text)),
      });
    }
    if (change.table !== 'budgets') {
      const what = text(change.items.label);
      const cost = text(budgetOf(change.cost)?.label ?? change.cost);
      if (change.table === 'uses') return text(`${LANG}.HouseRules.AlsoTakes`, { what, cost });
      const formula = parseFormula(change.formula);
      const amount = formula ? describeFormula(formula, { text, terms }) : change.formula;
      return text(`${LANG}.HouseRules.Heals`, { what, cost, amount });
    }
    const budget = budgetOf(change.id);
    return text(`${LANG}.HouseRules.Amount`, {
      what: text(budget?.plural ?? change.id),
      amount: `${change.amount}`,
      usual: `${budget?.amount ?? 0}`,
    });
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
        {#each set.changes as change (describe(change))}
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
