<script lang="ts">
  import { untrack } from 'svelte';

  import type { LatestUse } from '@module/api/turns';
  import { waysNotTaken, withoutWays } from '@module/live/activity-standing';
  import type { Localize } from '@module/lib/localize';
  import { LANG } from '@module/lib/localize';
  import type { CombatantView } from '@module/live/live-turns';
  import { HOLD_TIME } from '@module/live/preferences';
  import type { TurnPreferences } from '@module/live/preferences';
  import type { MachineDefinition } from '@module/model/definition';
  import type { Run } from '@module/model/runtime';
  import TurnChart from './TurnChart.svelte';

  interface Props {
    combatant: CombatantView;
    preferences: TurnPreferences;
    text: Localize;
    /** Told whether something that is being used, or was until recently, is drawn. */
    onbusy: (busy: boolean) => void;
  }

  const { combatant, preferences, text, onbusy }: Props = $props();

  const { turn, current, latest, targets } = $derived(combatant);
  // As text, which stays the same while the setting does, so that the diagrams are not drawn anew for nothing.
  const hidden = $derived((preferences.hiddenCharts[combatant.actor] ?? []).join(' '));

  /** What is being used, with its machines. */
  let doing = $state.raw<LatestUse & { machines: readonly MachineDefinition[]; label: string; run?: Run }>();
  let opened = $state(true);

  // Changes only when something about the latest use does, unlike the view, which is made anew at every change.
  const progress = $derived(
    latest && JSON.stringify([latest.use.id, latest.use.waitsFor, latest.chart, latest.hosts, latest.certainty]),
  );
  $effect(() => {
    const inProgress = progress;
    const turnGoesOn = current;
    return untrack(() => follow(inProgress !== undefined, turnGoesOn));
  });

  /**
   * Show what is being used.
   * @param used - Whether anything was used in the turn being taken now
   * @param turnGoesOn - Whether it is the combatant's turn
   * @returns What to do before the next change
   */
  function follow(used: boolean, turnGoesOn: boolean): (() => void) | undefined {
    // Whatever was over before this was opened is not news.
    const old = opened && !latest?.use.waitsFor;
    opened = false;
    if (old) return undefined;

    const outOfTurn = !turnGoesOn && turn.charts.some(({ id, ownTurn }) => ownTurn && id === doing?.chart);
    if (!used && outOfTurn && !untilDismissed) doing = undefined;
    let outdated = false;
    if (latest) {
      const { use, machines: translated, run, ...where } = latest;
      const hit = targets.get(use.id) ?? [];
      const title = use.name ?? text(`${LANG}.Live.Private`);
      const caption = hit.length > 0 ? text(`${LANG}.Live.Doing`, { name: title, targets: hit.join(', ') }) : title;
      void translated.then(found => {
        if (!outdated) doing = { use, ...where, machines: found, label: caption, ...(run && { run }) };
      });
    }
    return () => {
      outdated = true;
    };
  }

  // Its charts go on while it is shown, also after the card is done with. As text, so that it changes only if they do.
  const standing = $derived(latest?.run && JSON.stringify(latest.run));
  $effect(() => {
    if (standing === undefined) return;
    untrack(() => {
      if (doing && latest?.run && latest.use.id === doing.use.id) doing = { ...doing, run: latest.run };
    });
  });

  // Once it is over it stays for a while, as it can take less time than it does to notice it.
  const over = $derived(!latest?.use.waitsFor);
  // What has no diagram of its own has nothing to dismiss.
  const untilDismissed = $derived(preferences.holdTime === 0 && doing !== undefined && doing.machines.length > 0);
  const holdTime = $derived(preferences.holdTime || HOLD_TIME.initial);
  const dismiss = (): void => {
    doing = undefined;
  };
  $effect(() => {
    if (!doing || !over || untilDismissed) return undefined;
    const timer = setTimeout(dismiss, holdTime * 1000);
    return () => {
      clearTimeout(timer);
    };
  });

  const busy = $derived(doing !== undefined);
  $effect(() => {
    onbusy(busy);
  });

  // Taken apart, so that a diagram is laid out again only if what it consists of changes.
  const all = $derived(doing?.machines ?? []);
  const notTaken = $derived(waysNotTaken(all, doing?.run));
  const machines = $derived(withoutWays(all, notTaken));
  const label = $derived(doing?.label ?? '');
  const marks = $derived(
    preferences.markDifferences && doing ? combatant.marksOn(doing.use.card, doing.machines) : undefined,
  );
</script>

{#each turn.charts as chart (chart.id)}
  {#if !hidden.split(' ').includes(chart.id) && !preferences.hiddenSections.includes(chart.id)}
    <TurnChart
      {chart}
      {current}
      {hidden}
      doing={doing?.chart === chart.id ? doing : undefined}
      {machines}
      {label}
      {all}
      latest={latest?.chart === chart.id ? latest.hosts : undefined}
      {over}
      {preferences}
      subject={combatant.name}
      {marks}
      inform={combatant.inform}
      ondismiss={over && untilDismissed ? dismiss : undefined}
      {text} />
  {/if}
{/each}
