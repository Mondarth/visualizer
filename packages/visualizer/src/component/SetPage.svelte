<script lang="ts">
  import type { Localize } from '@mondarth/visualizer-api';
  import type { Known } from '@module/house-rules/describe';
  import { describeChange } from '@module/house-rules/describe';
  import { LANG } from '@module/lib/localize';
  import type { SetOnPage } from '@module/set-page/data';

  interface Props {
    /** What the page is called. Left out if it is not to be shown, as where the journal has the same name. */
    name: string | undefined;
    set: SetOnPage;
    known: Known;
  }

  const { name, set, known }: Props = $props();

  const text: Localize = $derived(known.text);
  // The ID is shown beside a description that does not begin with it.
  const lines = $derived(
    set.changes.map(change => {
      const described = describeChange(change, known);
      return { ...change, described, beside: described.startsWith(change.id) ? undefined : change.id };
    }),
  );
  const tables = $derived([...Map.groupBy(lines, ({ table }) => table)]);
</script>

{#if name !== undefined}<header class="journal-page-header"><h1>{name}</h1></header>{/if}
{#if set.hint}<p>{text(set.hint)}</p>{/if}
<p>{text(`${LANG}.SetPage.Kind.${set.kind}`, { version: `${set.version ?? 1}` })}</p>
{#if set.vocabularyOf}<p>{text(`${LANG}.SetPage.SameNames`, { edition: set.vocabularyOf })}</p>{/if}
{#each tables as [table, entries] (table)}
  <h2>{text(`${LANG}.SetPage.Table.${table}`)}</h2>
  <ul>
    {#each entries as { chart, id, described, beside, note } (`${chart ?? ''} ${id}`)}
      <li>
        {described}
        {#if beside !== undefined}<code>{beside}</code>{/if}
        {#if note}<p class="hint">{note}</p>{/if}
      </li>
    {/each}
  </ul>
{:else}
  <p>{text(`${LANG}.SetPage.Empty`)}</p>
{/each}

<style>
  .hint {
    margin: 0;
  }
</style>
