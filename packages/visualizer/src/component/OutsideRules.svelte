<script lang="ts">
  import type { Localize } from '@module/lib/localize';
  import { LANG } from '@module/lib/localize';
  import type { OutsideRulesView } from '@module/live/live-turns';
  import type { Basis } from '@module/outside/rules';
  import { ACTIONS, BASES } from '@module/outside/rules';

  interface Props {
    view: OutsideRulesView;
    text: Localize;
  }

  const { view, text }: Props = $props();

  const { rules, spent, control } = $derived(view);
  const allowed = (yes: boolean): string => text(`${LANG}.Outside.${yes ? 'allowed' : 'forbidden'}`);
  const summary = $derived(
    text(`${LANG}.Outside.Summary.${rules.basis}`, {
      attacks: allowed(rules.attacks),
      spells: allowed(rules.spells),
      actions: `${rules.actions}`,
    }),
  );
</script>

{#snippet spending()}
  {#if rules.basis === 'limit'}
    {#each spent as { actor, name, actions } (actor)}
      <p>
        {text(`${LANG}.Outside.Spent`, { name, spent: `${actions}`, of: `${rules.actions}` })}
        {#if control}
          <button
            type="button"
            aria-label={text(`${LANG}.Outside.ResetOne`, { name })}
            onclick={() => {
              control.reset(actor);
            }}>
            {text(`${LANG}.Outside.Reset`)}
          </button>
        {/if}
      </p>
    {/each}
  {/if}
{/snippet}

{#if control}
  <details>
    <summary>{summary}</summary>
    <p class="hint">{text(`${LANG}.Outside.Hint`)}</p>
    <label>
      {text(`${LANG}.Outside.Basis`)}
      <select
        value={rules.basis}
        onchange={({ currentTarget }) => {
          control.set({ basis: currentTarget.value as Basis });
        }}>
        {#each BASES as basis (basis)}
          <option value={basis}>{text(`${LANG}.Outside.Choice.${basis}`)}</option>
        {/each}
      </select>
    </label>
    {#if rules.basis === 'switches'}
      {#each ['attacks', 'spells'] as const as kind (kind)}
        <label>
          <input
            type="checkbox"
            checked={rules[kind]}
            onchange={({ currentTarget }) => {
              control.set({ [kind]: currentTarget.checked });
            }} />
          {text(`${LANG}.Outside.${kind}`)}
        </label>
      {/each}
    {:else if rules.basis === 'limit'}
      <label>
        {text(`${LANG}.Outside.Actions`)}
        <input
          type="number"
          min={ACTIONS.min}
          max={ACTIONS.max}
          step="1"
          value={rules.actions}
          onchange={({ currentTarget }) => {
            if (currentTarget.value !== '' && currentTarget.validity.valid) {
              control.set({ actions: currentTarget.valueAsNumber });
            } else currentTarget.value = `${rules.actions}`;
          }} />
      </label>
      <button
        type="button"
        onclick={() => {
          control.reset();
        }}>
        {text(`${LANG}.Outside.ResetAll`)}
      </button>
      {@render spending()}
    {/if}
    {#if rules.exceptions.length > 0}
      <h4>{text(`${LANG}.Outside.Exceptions`)}</h4>
      {#each rules.exceptions as exception (`${exception.type}.${exception.identifier}`)}
        <p>
          {exception.name}: {text(`${LANG}.Outside.${exception.ruling}`)}
          <button
            type="button"
            aria-label={text(`${LANG}.Outside.RemoveOne`, { name: exception.name })}
            onclick={() => {
              control.removeException(exception);
            }}>
            {text(`${LANG}.Outside.Remove`)}
          </button>
        </p>
      {/each}
    {/if}
  </details>
{:else if rules.basis !== 'everything'}
  <div>
    <p>{summary}</p>
    {@render spending()}
  </div>
{/if}

<style>
  details,
  div {
    flex: none;
  }

  summary {
    cursor: pointer;
  }

  label,
  details p:not(.hint) {
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }

  p,
  h4 {
    margin: 0.25rem 0;
  }

  h4 {
    font-size: 1em;
  }

  input[type='number'] {
    width: 4rem;
  }

  button {
    width: auto;
    min-height: 0;
    padding: 0 0.5rem;
  }

  .hint {
    font-style: italic;
  }
</style>
