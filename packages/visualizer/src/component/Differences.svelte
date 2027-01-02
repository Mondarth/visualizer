<script lang="ts">
  import type { Localize } from '@mondarth/visualizer-api';
  import type { Difference, Differences } from '@module/compare/differences';
  import { KEPT_CASES } from '@module/compare/differences';
  import { LANG } from '@module/lib/localize';

  interface Props {
    differences: Pick<Differences, keyof Differences>;
    text: Localize;
  }

  const { differences, text }: Props = $props();

  const PREFIX = `${LANG}.Differences`;
  const { current, kept } = $derived(differences.read());
</script>

{#snippet action(name: string, title: string, act: () => unknown, hint?: string)}
  <button
    type="button"
    aria-label={text(`${PREFIX}.Of`, { action: text(`${PREFIX}.${name}`), name: title })}
    data-tooltip={hint}
    onclick={() => void act()}>
    {text(`${PREFIX}.${name}`)}
  </button>
{/snippet}

{#snippet list(cases: Difference[], isKept: boolean)}
  <ul>
    {#each cases as { id, title, lines } (id)}
      <li>
        <strong>{title}</strong>
        {#each lines as { label, value }, index (index)}
          <p>{label}: {value}</p>
        {/each}
        <div class="actions">
          {#if !isKept}
            {@render action(
              'Keep',
              title,
              () => differences.keep(id),
              text(`${PREFIX}.KeepHint`, { count: `${KEPT_CASES}` }),
            )}
          {/if}
          {@render action('Copy', title, () => differences.copy(id), text(`${PREFIX}.CopyHint`))}
          {#if isKept}
            {@render action('Delete', title, () => differences.forget(id))}
          {:else}
            {@render action('Dismiss', title, () => {
              differences.dismiss(id);
            })}
          {/if}
        </div>
      </li>
    {/each}
  </ul>
{/snippet}

{#if current.length + kept.length > 0}
  <div class="differences">
    {#if current.length > 0}
      <details open>
        <summary>{text(`${PREFIX}.Title`, { count: `${current.length}` })}</summary>
        {@render list(current, false)}
        {#if current.length > 1}
          <button
            type="button"
            onclick={() => {
              differences.dismiss();
            }}>
            {text(`${PREFIX}.DismissAll`)}
          </button>
        {/if}
      </details>
    {/if}
    {#if kept.length > 0}
      <details>
        <summary>{text(`${PREFIX}.Kept`, { count: `${kept.length}` })}</summary>
        {@render list(kept, true)}
        <button
          type="button"
          data-tooltip={text(`${PREFIX}.ExportHint`)}
          onclick={() => {
            differences.exportKept();
          }}>
          {text(`${PREFIX}.ExportAll`)}
        </button>
      </details>
    {/if}
  </div>
{/if}

<style>
  /* It scrolls by itself, so that the turns keep most of the window. */
  .differences {
    flex: none;
    max-height: 35%;
    overflow-y: auto;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--color-level-error, currentcolor);
    border-radius: 6px;
  }

  summary {
    cursor: pointer;
    font-weight: bold;
  }

  ul {
    margin: 0.25rem 0;
    padding: 0;
    list-style: none;
  }

  li {
    margin: 0 0 0.5rem;
  }

  p {
    margin: 0;
  }

  .actions {
    display: flex;
    gap: 0.35rem;
    margin-top: 0.25rem;
  }

  button {
    width: auto;
    min-height: 0;
    padding: 0 0.5rem;
  }
</style>
