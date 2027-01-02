<script lang="ts">
  import type { Localize, MachineDefinition } from '@mondarth/visualizer-api';
  import { describeChange } from '@module/house-rules/describe';
  import type { HouseRulesControl } from '@module/house-rules/settings';
  import { LANG } from '@module/lib/localize';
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
          <li>{describeChange(change, { terms, rules, charts, text })}</li>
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
