<script lang="ts">
  import { SvelteMap } from 'svelte/reactivity';

  import type { Localize } from '@module/lib/localize';
  import { LANG } from '@module/lib/localize';
  import type { LiveView } from '@module/live/live-turns';
  import type { PreferenceStore } from '@module/live/preferences';
  import { HOLD_TIME, PREFERENCES } from '@module/live/preferences';
  import CombatantTurn from './CombatantTurn.svelte';

  interface Props {
    live: { read: () => LiveView };
    preferences: PreferenceStore;
    text: Localize;
  }

  const { live, preferences, text }: Props = $props();

  const view = $derived(live.read());
  const chosen = $derived(preferences.read());
  // Whoever's turn it is stands open, apart from what the user opened or closed.
  const expanded = new SvelteMap<string, boolean>();
</script>

<div class="turns">
  {#if view.round === 0}
    <p>{text(`${LANG}.Live.None`)}</p>
  {:else}
    <h2>{text(`${LANG}.Live.Round`, { round: `${view.round}` })}</h2>
    <div class="options">
      {#each PREFERENCES as option (option)}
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
    {#if !view.recording}
      <p class="notice">{text(`${LANG}.Live.NoGM`)}</p>
    {/if}
    {#if view.partial}
      <p class="notice">{text(`${LANG}.Live.Partial`)}</p>
    {/if}
    <div class="combatants" data-scrolls>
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
        <p>{text(`${LANG}.Live.Nobody`)}</p>
      {/each}
    </div>
  {/if}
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

  .options input[type='number'] {
    width: 4rem;
  }

  .notice {
    font-style: italic;
  }
</style>
