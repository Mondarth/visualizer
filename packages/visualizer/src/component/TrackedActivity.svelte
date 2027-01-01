<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity';

  import type { Localize } from '@module/lib/localize';
  import { LANG } from '@module/lib/localize';
  import type { LiveView } from '@module/live/live-turns';
  import type { TurnPreferences } from '@module/live/preferences';
  import LastingEffect from './LastingEffect.svelte';
  import UsedActivity from './UsedActivity.svelte';

  interface Props {
    view: Pick<LiveView, 'tracked' | 'lasting'>;
    preferences: TurnPreferences;
    text: Localize;
  }

  const { view, preferences, text }: Props = $props();

  // What was over before this was opened, or was shown before, is not news. Not reactive, as it only counts when something
  // is first shown.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const seen = new Set<string>();
  const note = (): void => {
    for (const { use } of view.tracked) if (!use.waitsFor) seen.add(use.id);
  };
  note();
  $effect(note);

  const running = new SvelteSet<string>();
  const lasting = new SvelteSet<string>();
  const setIn =
    (set: SvelteSet<string>, id: string) =>
    (shown: boolean): void => {
      if (shown) set.add(id);
      else set.delete(id);
    };
</script>

{#if running.size === 0}<p>{text(`${LANG}.Track.Nothing`)}</p>{/if}
{#each view.tracked as activity (`${activity.use.combatant} ${activity.use.card}`)}
  <UsedActivity
    outside={activity}
    old={seen.has(activity.use.id)}
    {preferences}
    {text}
    onshown={setIn(running, activity.use.card)} />
{/each}
{#if lasting.size > 0}<h3>{text(`${LANG}.Track.Lasting`)}</h3>{/if}
{#each view.lasting as effect (effect.id)}
  <LastingEffect lasting={effect} {preferences} {text} onshown={setIn(lasting, effect.id)} />
{/each}

<style>
  p,
  h3 {
    flex: none;
    margin: 0;
  }

  h3 {
    font-size: 1em;
  }
</style>
