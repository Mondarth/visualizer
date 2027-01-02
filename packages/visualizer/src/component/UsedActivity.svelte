<script lang="ts">
  import { untrack } from 'svelte';

  import { createDescriber } from '@module/diagram/describe';
  import { standingOf } from '@module/api/systems';
  import { runStanding, waysNotTaken, withoutWays } from '@module/live/activity-standing';
  import type { Localize } from '@module/lib/localize';
  import { LANG } from '@module/lib/localize';
  import type { UseView } from '@module/live/live-turns';
  import type { TurnPreferences } from '@module/live/preferences';
  import { HOLD_TIME } from '@module/live/preferences';
  import { standAlone } from '@module/model/compose';
  import type { MachineDefinition } from '@module/model/definition';
  import StateDiagram from './StateDiagram.svelte';

  interface Props {
    /** What somebody did, always from the same chat card. */
    outside: UseView;
    /** Whether it was over before anybody was looking, which is not news. */
    old: boolean;
    preferences: TurnPreferences;
    text: Localize;
    /** Told whether it is shown. */
    onshown?: (shown: boolean) => void;
  }

  const { outside, old, preferences, text, onshown }: Props = $props();

  const { name, use, targets, run } = $derived(outside);
  const title = $derived(use.name ?? text(`${LANG}.Live.Private`));
  const label = $derived(
    targets.length > 0 ? text(`${LANG}.Live.Doing`, { name: title, targets: targets.join(', ') }) : title,
  );

  let machines = $state.raw<readonly MachineDefinition[]>([]);
  const translated = $derived(outside.machines);
  $effect(() => {
    let outdated = false;
    void translated.then(found => {
      if (!outdated) machines = found;
    });
    return () => {
      outdated = true;
    };
  });
  const notTaken = $derived(waysNotTaken(machines, run));
  const definition = $derived(standAlone(label, withoutWays(machines, notTaken)));
  const describer = $derived(createDescriber(machines, text));
  const marks = $derived(preferences.markDifferences ? outside.marksOn(use.card, machines) : undefined);
  const standing = $derived((run && runStanding(machines, run)) ?? standingOf(machines, use.waitsFor));

  let shown = $state(untrack(() => !old));
  let expanded = $state(true);
  // Several attacks can be rolled from one card, and what was dismissed can go on.
  const progress = $derived(JSON.stringify([use.id, use.waitsFor]));
  const first = untrack(() => progress);
  $effect(() => {
    if (progress !== first) shown = true;
  });

  $effect(() => {
    onshown?.(shown);
    return () => onshown?.(false);
  });

  const over = $derived(!use.waitsFor);
  const dismiss = (): void => {
    shown = false;
  };
  const { holdTime } = $derived(preferences);
  $effect(() => {
    // What has no diagram has nothing to dismiss.
    if (!shown || !over || (holdTime === 0 && machines.length > 0)) return undefined;
    const timer = setTimeout(dismiss, (holdTime || HOLD_TIME.initial) * 1000);
    return () => {
      clearTimeout(timer);
    };
  });
</script>

{#if shown}
  <section aria-label={name}>
    <h3>
      {name}
      <button
        type="button"
        class="dismiss icon fa-solid fa-xmark"
        aria-label={text(`${LANG}.Diagram.Dismiss`)}
        data-tooltip
        onclick={dismiss}></button>
    </h3>
    {#if definition}
      <StateDiagram
        {definition}
        {describer}
        {text}
        active={standing.active}
        follow={preferences.doNotFollow ? undefined : standing.focus}
        subject={name}
        {marks}
        bind:expanded />
    {:else}
      <p>{label}</p>
    {/if}
  </section>
{/if}

<style>
  section {
    flex: none;
  }

  h3,
  p {
    margin: 0 0 0.25rem;
  }

  h3 {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 1em;
  }

  .dismiss {
    flex: none;
    width: 1.75rem;
    min-height: 0;
    height: 1.75rem;
    padding: 0;
  }
</style>
