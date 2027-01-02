<script lang="ts">
  import type { Info, LatestUse, TurnChart } from '@module/api/turns';
  import type { Mark } from '@module/compare/marks';
  import { createDescriber } from '@module/diagram/describe';
  import { standingOf } from '@module/api/systems';
  import { runStanding } from '@module/live/activity-standing';
  import type { Localize } from '@module/lib/localize';
  import type { TurnPreferences } from '@module/live/preferences';
  import type { ActiveNodes, Activity } from '@module/model/compose';
  import { NESTED, nestMachines, occupy, onlyRegion, regionOf, withoutRegions } from '@module/model/compose';
  import type { MachineDefinition } from '@module/model/definition';
  import type { Fact } from '@module/model/facts';
  import { factsAt } from '@module/model/facts';
  import type { Run } from '@module/model/runtime';
  import StateDiagram from './StateDiagram.svelte';

  interface Props {
    chart: TurnChart;
    /** Whether it is the combatant's turn now. */
    current: boolean;
    /** The IDs of the charts that the user hid, separated by spaces. */
    hidden: string;
    /** What is being used, if that is carried out in this chart. */
    doing?: (LatestUse & { run?: Run }) | undefined;
    /** Its machines, without those of ways in which it was not used. */
    machines: readonly MachineDefinition[];
    /** All of them. */
    all: readonly MachineDefinition[];
    /** What to call it. */
    label: string;
    /** Where the latest use was carried out, if that was in this chart. */
    latest?: LatestUse['hosts'] | undefined;
    /** Whether that is over. */
    over: boolean;
    preferences: TurnPreferences;
    /** The name of the combatant. */
    subject: string;
    marks: ReadonlyMap<string, Mark> | undefined;
    inform: (fact: Fact) => Info[];
    /** Removes what is being used from the diagram. Absent while that cannot be dismissed. */
    ondismiss?: (() => void) | undefined;
    text: Localize;
  }

  const {
    chart,
    current,
    hidden,
    doing,
    machines,
    all,
    label,
    latest,
    over,
    preferences,
    subject,
    marks,
    inform,
    ondismiss,
    text,
  }: Props = $props();

  // Each by itself, as these stay the same while the chart is described anew at every change.
  const whole = $derived(preferences.hideInaccessible ? chart.machine : chart.whole);
  const machine = $derived(withoutRegions(whole, hidden.split(' ')));
  const describer = $derived(createDescriber([machine, ...all], text));
  const ongoing = $derived(chart.ongoing);
  const focused = $derived(preferences.scope === 'current');
  /** Whether it consists of several charts, each of which can be hidden. */
  const hasRegions = $derived(whole.nodes.some(({ type }) => type === 'region'));

  const has = (id: string): boolean => machine.nodes.some(node => node.id === id);
  // What was being used can outlast the state it was in.
  const host = $derived(doing?.hosts.find(has));

  // With only the current part wanted, there is none while nothing goes on.
  const definition = $derived.by(() => {
    if (host === undefined) {
      if (!focused) return machine;
      const around = ongoing === undefined ? undefined : regionOf(machine, ongoing);
      return around && onlyRegion(machine, around);
    }
    const nested = nestMachines(machine, { host, label, machines });
    const region = focused ? regionOf(machine, host) : undefined;
    return region ? onlyRegion(nested, region) : nested;
  });

  // What is active, and what to keep in view.
  const standing = $derived.by((): { active: ActiveNodes; follow: string | undefined } => {
    const settled = chart.active;
    if (doing && host !== undefined) {
      const { active: within, focus: step } =
        (doing.run && runStanding(all, doing.run)) ?? standingOf(all, doing.use.waitsFor);
      // Once it is over the turn has moved on, even while its diagram is held.
      const around = over ? settled : occupy(machine, settled, host, doing.certainty);
      const nested: [string, Activity][] = within.size > 0 ? [[NESTED, 'certain'], ...within] : [];
      return { active: new Map([...around, ...nested]), follow: step ?? host };
    }
    // Otherwise the most recent state is the one that the latest use led to.
    const region = latest && regionOf(machine, latest[0]);
    const ids = [...settled.keys()];
    const reached = region && ids.findLast(id => regionOf(machine, id) === region);
    // Before anything was used, that is what the first region of the turn is in, rather than the turn as a whole.
    const start = ids.map(id => regionOf(machine, id)).find(found => found);
    const first = start && ids.findLast(id => regionOf(machine, id) === start);
    return { active: settled, follow: reached ?? first ?? ids[0] };
  });

  /**
   * Find the chart that a node belongs to, also while only a part of the turn is drawn.
   * @param id - The node
   * @returns The ID of the chart, or `undefined` for what belongs to the turn as a whole
   */
  function chartOf(id: string): string | undefined {
    const inside = id === NESTED || id.startsWith(`${NESTED}/`);
    return regionOf(machine, inside ? (host ?? '') : id)?.id;
  }

  // Open while there is something to follow, unless the user decided otherwise.
  let opened = $state<boolean>();
  const expanded = $derived(opened ?? ((chart.ownTurn && current) || doing !== undefined));
</script>

{#if definition}
  <StateDiagram
    {definition}
    {describer}
    {text}
    active={standing.active}
    follow={preferences.doNotFollow ? undefined : standing.follow}
    {subject}
    {marks}
    inform={(id: string) => factsAt(definition, id).flatMap(inform)}
    {...hasRegions ? { chartOf } : { chart: chart.id }}
    {ondismiss}
    bind:expanded={
      () => expanded,
      shown => {
        if (shown !== expanded) opened = shown;
      }
    } />
{/if}
