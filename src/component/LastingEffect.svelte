<script lang="ts">
  import { untrack } from 'svelte';

  import { createDescriber } from '@module/diagram/describe';
  import { runStanding, waysNotTaken, withoutWays } from '@module/dnd5e/activity-standing';
  import { waitsOf } from '@module/engine/run';
  import type { Localize } from '@module/lib/localize';
  import { LANG } from '@module/lib/localize';
  import type { LastingView } from '@module/live/live-turns';
  import type { TurnPreferences } from '@module/live/preferences';
  import { standAlone } from '@module/model/compose';
  import type { MachineDefinition } from '@module/model/definition';
  import StateDiagram from './StateDiagram.svelte';

  interface Props {
    /** What lasts, always from the same use. */
    lasting: LastingView;
    preferences: TurnPreferences;
    text: Localize;
    /** Told whether it is listed. */
    onshown: (shown: boolean) => void;
  }

  const { lasting, preferences, text, onshown }: Props = $props();

  const { name, title, targets, run, over, longAction, held } = $derived(lasting);
  const label = $derived(
    targets.length > 0
      ? text(`${LANG}.Track.LastingOn`, { name, title, targets: targets.join(', ') })
      : text(`${LANG}.Track.LastingOf`, { name, title }),
  );

  let machines = $state.raw<readonly MachineDefinition[]>([]);
  const translated = $derived(lasting.machines);
  $effect(() => {
    let outdated = false;
    void translated.then(found => {
      // What was done to begin with is over. Only what came of it lasts.
      if (!outdated) machines = found.filter(({ kind }) => kind !== 'activity');
    });
    return () => {
      outdated = true;
    };
  });
  const notTaken = $derived(waysNotTaken(machines, run));
  const definition = $derived(standAlone(label, withoutWays(machines, notTaken)));
  const describer = $derived(createDescriber(machines, text));
  const active = $derived(runStanding(machines, run)?.active ?? new Map<string, never>());
  const marks = $derived(preferences.markDifferences ? lasting.marks(machines) : undefined);
  const waits = $derived(waitsOf(run, machines).length > 0);

  // What ended before anybody was looking is not news.
  let listed = $state(untrack(() => !over));
  let expanded = $state(false);
  /** Whether something happened to it that has not been shown for long enough. */
  let isNews = $state(false);
  let chosen = false;

  const { holdTime } = $derived(preferences);
  // As text, which changes only if something happens to what lasts, and not to the activity that it came from.
  const progress = $derived(
    JSON.stringify([
      over,
      run.instances
        .filter(({ definition: id }) => machines.some(machine => machine.id === id))
        .map(({ id, possible }) => [id, possible]),
    ]),
  );
  let known: string | undefined;
  $effect(() => {
    if (machines.length === 0) return;
    const before = known;
    known = progress;
    if (before === undefined || before === progress) return;
    chosen = false;
    isNews = true;
    expanded = true;
  });

  $effect(() => {
    if (!isNews || waits || holdTime === 0) return undefined;
    const timer = setTimeout(() => {
      isNews = false;
      if (over) listed = false;
      else if (!chosen) expanded = false;
    }, holdTime * 1000);
    return () => {
      clearTimeout(timer);
    };
  });

  const isShown = $derived(listed && definition !== undefined);
  $effect(() => {
    onshown(isShown);
    return () => {
      onshown(false);
    };
  });
</script>

{#if listed && definition}
  <div class="lasting">
    {#if longAction?.underway}
      <p>
        {text(`${LANG}.LongAction.Turn`, { name: title, turn: `${longAction.taken}`, of: `${longAction.of}` })}.
        {text(`${LANG}.LongAction.${held ? 'Held' : 'Early'}`)}
      </p>
    {/if}
    <StateDiagram
      {definition}
      {describer}
      {text}
      {active}
      {marks}
      subject={name}
      bind:expanded={
        () => expanded,
        shown => {
          if (shown !== expanded) chosen = true;
          expanded = shown;
        }
      } />
    {#if over && holdTime === 0}
      <button
        type="button"
        class="icon fa-solid fa-xmark"
        aria-label={text(`${LANG}.Diagram.Dismiss`)}
        data-tooltip
        onclick={() => {
          listed = false;
        }}></button>
    {/if}
  </div>
{/if}

<style>
  .lasting {
    position: relative;
    flex: none;
  }

  button {
    position: absolute;
    top: 0.5rem;
    right: 0.5rem;
    width: 1.75rem;
    min-height: 0;
    height: 1.75rem;
    padding: 0;
  }
</style>
