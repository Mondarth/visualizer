<script lang="ts">
  import { untrack } from 'svelte';

  import { createDescriber } from '@module/diagram/describe';
  import { activityStanding, runStanding, waysNotTaken, withoutWays } from '@module/dnd5e/activity-standing';
  import type { Info } from '@module/dnd5e/read-fact';
  import type { Localize } from '@module/lib/localize';
  import { LANG } from '@module/lib/localize';
  import type { CombatantView } from '@module/live/live-turns';
  import { HOLD_TIME } from '@module/live/preferences';
  import type { TurnPreferences } from '@module/live/preferences';
  import type { LatestUse } from '@module/live/turn-state';
  import type { Run } from '@module/model/runtime';
  import type { ActiveNodes, Activity } from '@module/model/compose';
  import { NESTED, nestMachines, occupy, onlyRegion, regionOf, withoutRegions } from '@module/model/compose';
  import type { MachineDefinition } from '@module/model/definition';
  import { factsAt } from '@module/model/facts';
  import { hostWithin } from '@module/model/definitions/multiattack';
  import StateDiagram from './StateDiagram.svelte';

  interface Props {
    combatant: CombatantView;
    preferences: TurnPreferences;
    text: Localize;
  }

  const { combatant, preferences, text }: Props = $props();

  const ATTACKING = 'action.attacking';

  const { state: turn, current, latest, targets } = $derived(combatant);
  const whole = $derived(preferences.hideInaccessible ? combatant.machine : combatant.wholeMachine);
  // As text, which stays the same while the setting does, so that the diagram is not drawn anew for nothing.
  const hidden = $derived((preferences.hiddenCharts[combatant.actor] ?? []).join(' '));
  const machine = $derived(withoutRegions(whole, hidden.split(' ')));
  const REACTION = 'reaction';
  const reactionChart = $derived(combatant.reactionMachine);

  /** What is being used, with its machines. */
  let doing = $state.raw<LatestUse & { machines: readonly MachineDefinition[]; label: string; run?: Run }>();
  let opened = $state(true);

  // Changes only when something about the latest use does, unlike the view, which is made anew at every change.
  const progress = $derived(
    latest && JSON.stringify([latest.use.id, latest.use.waitsFor, latest.machine, latest.host, latest.certainty]),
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

    const outOfTurn = doing?.machine === 'turn' && !turnGoesOn;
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

  // Taken apart, so that a diagram is laid out again only if what it consists of changes.
  const all = $derived(doing?.machines ?? []);
  const notTaken = $derived(waysNotTaken(all, doing?.run));
  const machines = $derived(withoutWays(all, notTaken));
  const label = $derived(doing?.label ?? '');
  const host = $derived(doing && hostWithin(machine, doing.host));
  const place = $derived(doing?.machine);
  const describer = $derived(createDescriber([machine, reactionChart, ...all], text));
  const { doNotFollow, show } = $derived(preferences);
  const focused = $derived(show === 'part');

  /**
   * Put what is being used into the machine it belongs to.
   * @param definition - The machine
   * @param which - Which one it is
   * @returns The machine to draw
   */
  function compose(definition: MachineDefinition, which: LatestUse['machine']): MachineDefinition {
    if (host === undefined || place !== which) {
      // Between the attacks of one Attack action the focus stays on it.
      const goesOn = focused && which === 'turn' && turn.active.get(ATTACKING) === 'certain';
      const action = goesOn ? regionOf(definition, ATTACKING) : undefined;
      return action ? onlyRegion(definition, action) : definition;
    }
    // What was being used can outlast the state it was in.
    if (!definition.nodes.some(({ id }) => id === host)) return definition;
    const nested = nestMachines(definition, { host, label, machines });
    const region = focused ? regionOf(definition, host) : undefined;
    return region ? onlyRegion(nested, region) : nested;
  }

  const turnMachine = $derived(compose(machine, 'turn'));
  const reactionMachine = $derived(compose(reactionChart, 'reaction'));

  /**
   * Find what is active in a machine, and what to keep in view.
   * @param definition - The machine, without what is being used
   * @param which - Which one it is
   * @param settled - What is active in it apart from that
   * @returns The active nodes, and the one to follow
   */
  function stand(
    definition: MachineDefinition,
    which: LatestUse['machine'],
    settled: ActiveNodes,
  ): { active: ActiveNodes; follow: string | undefined } {
    if (doing?.machine === which && definition.nodes.some(({ id }) => id === host)) {
      const { active: within, focus: step } =
        (doing.run && runStanding(doing.machines, doing.run)) ?? activityStanding(doing.machines, doing.use.waitsFor);
      // Once it is over the turn has moved on, even while its diagram is held.
      const around = over ? settled : occupy(definition, settled, host ?? '', doing.certainty);
      const nested: [string, Activity][] = within.size > 0 ? [[NESTED, 'certain'], ...within] : [];
      const active: ActiveNodes = new Map([...around, ...nested]);
      return { active, follow: step ?? host };
    }
    // Otherwise the most recent state is the one that the latest use led to.
    const region = latest?.machine === which ? regionOf(definition, latest.host) : undefined;
    const ids = [...settled.keys()];
    const reached = region && ids.findLast(id => regionOf(definition, id) === region);
    // Before anything was used, that is what the first region of the turn is in, rather than the turn as a whole.
    const start = ids.map(id => regionOf(definition, id)).find(found => found);
    const first = start && ids.findLast(id => regionOf(definition, id) === start);
    return { active: settled, follow: reached ?? first ?? ids[0] };
  }

  /**
   * Find what matters to a state about whoever is in it.
   * @param definition - The machine that is drawn
   * @param id - The state
   * @returns The information
   */
  const informOn = (definition: MachineDefinition, id: string): Info[] =>
    factsAt(definition, id).flatMap(combatant.inform);

  /**
   * Find the chart that a node of the turn belongs to, also while only a part of the turn is drawn.
   * @param id - The node
   * @returns The ID of the chart, or `undefined` for what belongs to the turn as a whole
   */
  function chartOf(id: string): string | undefined {
    const inside = id === NESTED || id.startsWith(`${NESTED}/`);
    return regionOf(machine, inside ? (host ?? '') : id)?.id;
  }

  const marks = $derived(
    preferences.markDifferences && doing ? combatant.marksOn(doing.use.card, doing.machines) : undefined,
  );
  const inTurn = $derived(stand(machine, 'turn', turn.active));
  const inReaction = $derived(stand(reactionChart, 'reaction', turn.reaction));

  // Open while there is something to follow, unless the user decided otherwise.
  let turnOpen = $state<boolean>();
  let reactionOpen = $state<boolean>();
  const showTurn = $derived(turnOpen ?? (current || place === 'turn'));
  const showReaction = $derived(reactionOpen ?? place === 'reaction');
</script>

<StateDiagram
  definition={turnMachine}
  {describer}
  {text}
  active={inTurn.active}
  follow={doNotFollow ? undefined : inTurn.follow}
  subject={combatant.name}
  {marks}
  inform={(id: string) => informOn(turnMachine, id)}
  {chartOf}
  ondismiss={over && untilDismissed ? dismiss : undefined}
  bind:expanded={
    () => showTurn,
    shown => {
      if (shown !== showTurn) turnOpen = shown;
    }
  } />
{#if !hidden.split(' ').includes(REACTION)}
  <StateDiagram
    definition={reactionMachine}
    chart={REACTION}
    {describer}
    {text}
    active={inReaction.active}
    follow={doNotFollow ? undefined : inReaction.follow}
    subject={combatant.name}
    {marks}
    inform={(id: string) => informOn(reactionMachine, id)}
    ondismiss={over && untilDismissed ? dismiss : undefined}
    bind:expanded={
      () => showReaction,
      shown => {
        if (shown !== showReaction) reactionOpen = shown;
      }
    } />
{/if}
