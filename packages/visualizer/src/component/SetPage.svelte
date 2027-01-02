<script lang="ts">
  import type { Known } from '@module/house-rules/describe';
  import { LANG } from '@module/lib/localize';
  import type { SetOnPage } from '@module/set-page/data';
  import SetContents from './SetContents.svelte';

  interface Props {
    /** What the page is called. */
    name: string;
    /** Whether the name is a heading, a field to change it in, or left out, as where the journal has the same name. */
    naming: 'heading' | 'field' | 'none';
    set: SetOnPage;
    known: Known;
  }

  const { name, naming, set, known }: Props = $props();
</script>

{#if naming === 'heading'}
  <header class="journal-page-header"><h1>{name}</h1></header>
{:else if naming === 'field'}
  <!-- Foundry saves it by its name, as the page's window is a form. -->
  <label class="name">
    {known.text(`${LANG}.SetPage.Name`)} <input type="text" name="name" value={name} required />
  </label>
{/if}
<SetContents {set} {known} />

<style>
  .name {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
</style>
