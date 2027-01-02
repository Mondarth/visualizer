<script lang="ts">
  import type { Localize } from '@mondarth/visualizer-api';
  import { LANG, listed } from '@module/lib/localize';
  import type { OutsideRulesView } from '@module/live/live-turns';
  import type { Basis } from '@module/outside/rules';
  import { AMOUNTS, BASES } from '@module/outside/rules';

  interface Props {
    view: OutsideRulesView;
    text: Localize;
  }

  const { view, text }: Props = $props();

  const { rules, terms, spent, control } = $derived(view);
  const allowed = (yes: boolean): string => text(`${LANG}.Outside.${yes ? 'allowed' : 'forbidden'}`);
  const choices = $derived({
    either: listed(
      terms.categories.map(({ inline }) => inline),
      'disjunction',
    ),
    all: listed(
      terms.categories.map(({ inline }) => inline),
      'conjunction',
    ),
    budget: terms.budget ?? '',
  });
  const summary = $derived(
    text(`${LANG}.Outside.Summary.${rules.basis}`, {
      ...choices,
      switches: terms.categories
        .map(({ id, inline }) => `${inline} ${allowed(rules.categories.includes(id))}`)
        .join(', '),
      amount: `${rules.amount}`,
    }),
  );
  /** What the game system has something to limit for. */
  const bases = $derived(
    BASES.filter(
      basis => basis === 'everything' || (basis === 'limit' ? terms.budget !== undefined : terms.categories.length > 0),
    ),
  );
</script>

{#snippet spending()}
  {#if rules.basis === 'limit'}
    {#each spent as { actor, name, amount } (actor)}
      <p>
        {text(`${LANG}.Outside.Spent`, { name, spent: `${amount}`, of: `${rules.amount}` })}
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

{#if control && bases.length > 1}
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
        {#each bases as basis (basis)}
          <option value={basis}>{text(`${LANG}.Outside.Choice.${basis}`, choices)}</option>
        {/each}
      </select>
    </label>
    {#if rules.basis === 'switches'}
      {#each terms.categories as { id, label } (id)}
        <label>
          <input
            type="checkbox"
            checked={rules.categories.includes(id)}
            onchange={({ currentTarget }) => {
              const others = rules.categories.filter(known => known !== id);
              control.set({ categories: currentTarget.checked ? [...others, id] : others });
            }} />
          {label}
        </label>
      {/each}
    {:else if rules.basis === 'limit'}
      <label>
        {text(`${LANG}.Outside.Amount`, { budget: terms.budget ?? '' })}
        <input
          type="number"
          min={AMOUNTS.min}
          max={AMOUNTS.max}
          step="1"
          value={rules.amount}
          onchange={({ currentTarget }) => {
            if (currentTarget.value !== '' && currentTarget.validity.valid) {
              control.set({ amount: currentTarget.valueAsNumber });
            } else currentTarget.value = `${rules.amount}`;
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
