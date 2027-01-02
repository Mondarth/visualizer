<script lang="ts">
  import type { Localize } from '@mondarth/visualizer-api';
  import { SvelteSet } from 'svelte/reactivity';

  import { LANG } from '@module/lib/localize';
  import type { LastingView } from '@module/live/live-turns';
  import type { TurnPreferences } from '@module/live/preferences';
  import LastingEffect from './LastingEffect.svelte';

  interface Props {
    lasting: readonly LastingView[];
    preferences: TurnPreferences;
    text: Localize;
  }

  const { lasting, preferences, text }: Props = $props();

  /** The IDs of those that are listed. What ended goes after a while. */
  const listed = new SvelteSet<string>();
</script>

{#if listed.size > 0}<h3>{text(`${LANG}.Track.Lasting`)}</h3>{/if}
{#each lasting as effect (effect.id)}
  <LastingEffect
    lasting={effect}
    {preferences}
    {text}
    onshown={(shown: boolean) => {
      if (shown) listed.add(effect.id);
      else listed.delete(effect.id);
    }} />
{/each}

<style>
  h3 {
    flex: none;
    margin: 0;
    font-size: 1em;
  }
</style>
