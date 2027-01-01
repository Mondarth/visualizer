<script lang="ts">
  import { untrack } from 'svelte';
  import { SvelteMap } from 'svelte/reactivity';

  import type { Localize } from '@module/lib/localize';
  import { LANG } from '@module/lib/localize';
  import type { LiveView } from '@module/live/live-turns';
  import type { PreferenceStore, View } from '@module/live/preferences';
  import { HOLD_TIME, PREFERENCES, VIEWS } from '@module/live/preferences';
  import type { Differences as DifferencesStore } from '@module/compare/differences';
  import CombatantTurn from './CombatantTurn.svelte';
  import Differences from './Differences.svelte';
  import OutsideRules from './OutsideRules.svelte';
  import TrackedActivity from './TrackedActivity.svelte';
  import UsedActivity from './UsedActivity.svelte';

  interface Props {
    live: { read: () => LiveView };
    preferences: PreferenceStore;
    differences: Pick<DifferencesStore, keyof DifferencesStore>;
    /** Opens the window to choose change sets in, for a GM. */
    onhouserules?: (() => void) | undefined;
    text: Localize;
  }

  const { live, preferences, differences, onhouserules, text }: Props = $props();

  const view = $derived(live.read());
  const chosen = $derived(preferences.read());
  // Whoever's turn it is stands open, apart from what the user opened or closed.
  const expanded = new SvelteMap<string, boolean>();
  // What was over before the window was opened is not news.
  const old = new Set(untrack(() => view.outside.filter(({ use }) => !use.waitsFor).map(({ use }) => use.id)));
</script>

<div class="turns">
  <h2>
    {view.round === 0 ? text(`${LANG}.Live.Outside`) : text(`${LANG}.Live.Round`, { round: `${view.round}` })}
  </h2>
  <div class="options">
    <label data-tooltip={text(`${LANG}.Setting.show.Hint`)}>
      {text(`${LANG}.Setting.show.Name`)}
      <select
        value={chosen.show}
        onchange={({ currentTarget }) => {
          preferences.setShow(currentTarget.value as View);
        }}>
        {#each VIEWS as option (option)}
          <option value={option}>{text(`${LANG}.Setting.show.Choice.${option}`)}</option>
        {/each}
      </select>
    </label>
    {#each PREFERENCES.filter(name => view.comparing || name !== 'markDifferences') as option (option)}
      <label data-tooltip={text(`${LANG}.Setting.${option}.Hint`)}>
        <input
          type="checkbox"
          checked={chosen[option]}
          onchange={({ currentTarget }) => {
            preferences.set(option, currentTarget.checked);
          }} />
        {text(`${LANG}.Setting.${option}.Name`)}
      </label>
    {/each}
    <label data-tooltip={text(`${LANG}.Setting.holdTime.Hint`)}>
      {text(`${LANG}.Setting.holdTime.Name`)}
      <input
        type="number"
        min={HOLD_TIME.min}
        max={HOLD_TIME.max}
        step={HOLD_TIME.step}
        value={chosen.holdTime}
        onchange={({ currentTarget }) => {
          if (currentTarget.value !== '' && currentTarget.validity.valid) {
            preferences.setHoldTime(currentTarget.valueAsNumber);
          } else currentTarget.value = `${chosen.holdTime}`;
        }} />
    </label>
  </div>
  {#if view.houseRules.length > 0 || onhouserules}
    <p class="house-rules">
      {text(`${LANG}.HouseRules.Active`, {
        sets: view.houseRules.map(({ label }) => text(label)).join(', ') || text(`${LANG}.HouseRules.None`),
      })}
      {#if onhouserules}
        <button type="button" onclick={onhouserules}>{text(`${LANG}.HouseRules.Open`)}</button>
      {/if}
    </p>
  {/if}
  {#if !view.recording}
    <p class="notice">{text(`${LANG}.Live.NoGM`)}</p>
  {/if}
  {#if view.partial}
    <p class="notice">{text(`${LANG}.Live.Partial`)}</p>
  {/if}
  {#if view.round === 0 || view.outsideRules.control}
    <OutsideRules view={view.outsideRules} {text} />
  {/if}
  {#if view.comparing && chosen.markDifferences}<Differences {differences} {text} />{/if}
  <div class="combatants" data-scrolls>
    {#if chosen.show === 'activity'}
      <TrackedActivity {view} preferences={chosen} {text} />
    {:else}
      {#if view.round === 0}<p>{text(`${LANG}.Live.None`)}</p>{/if}
      {#each view.outside as outside (outside.use.card)}
        <UsedActivity {outside} old={old.has(outside.use.id)} preferences={chosen} {text} />
      {/each}
      {#each view.combatants as combatant (combatant.id)}
        <CombatantTurn
          {combatant}
          preferences={chosen}
          onshow={(chart: string) => {
            preferences.setHidden(combatant.actor, chart, false);
          }}
          {text}
          bind:expanded={
            () => expanded.get(combatant.id) ?? combatant.current,
            shown => {
              if (shown !== (expanded.get(combatant.id) ?? combatant.current)) expanded.set(combatant.id, shown);
            }
          } />
      {:else}
        {#if view.round > 0}<p>{text(`${LANG}.Live.Nobody`)}</p>{/if}
      {/each}
    {/if}
  </div>
</div>

<style>
  .turns,
  .combatants {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 0.75rem;
    min-height: 0;
  }

  /* Only the turns scroll, so that the options stay within reach while the diagrams follow what happens. */
  .combatants {
    overflow-y: auto;
    container-type: size;
  }

  h2,
  p {
    flex: none;
    margin: 0;
  }

  .options {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    gap: 0.25rem 1rem;
  }

  .options label {
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }

  .options select {
    width: auto;
  }

  .options input[type='number'] {
    width: 4rem;
  }

  .house-rules {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.5rem;
  }

  .house-rules button {
    width: auto;
    min-height: 0;
    padding: 0 0.5rem;
  }

  .notice {
    font-style: italic;
  }
</style>
