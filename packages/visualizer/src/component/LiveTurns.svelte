<script lang="ts">
  import type { Localize } from '@mondarth/visualizer-api';
  import { untrack } from 'svelte';
  import { SvelteMap, SvelteSet } from 'svelte/reactivity';

  import { LANG } from '@module/lib/localize';
  import type { CombatantView, LiveView } from '@module/live/live-turns';
  import type { PreferenceStore, Scope } from '@module/live/preferences';
  import { HOLD_TIME, LASTING, PREFERENCES, SCOPES } from '@module/live/preferences';
  import type { Differences as DifferencesStore } from '@module/compare/differences';
  import CombatantTurn from './CombatantTurn.svelte';
  import Differences from './Differences.svelte';
  import LastingEffects from './LastingEffects.svelte';
  import OutsideRules from './OutsideRules.svelte';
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
  const sections = $derived([...view.sections, { id: LASTING, label: text(`${LANG}.Track.Lasting`) }]);
  const isShown = (section: string | undefined): boolean =>
    section === undefined || !chosen.hiddenSections.includes(section);
  // Whoever's turn it is stands open, apart from what the user opened or closed.
  const expanded = new SvelteMap<string, boolean>();
  // With only the current part of each chart shown, whoever uses something is worth a look, too.
  const busy = new SvelteSet<string>();
  const isOpen = ({ current, id }: CombatantView): boolean =>
    expanded.get(id) ?? (current || (chosen.scope === 'current' && busy.has(id)));
  // What was over before the window was opened is not news.
  const old = new Set(untrack(() => view.outside.filter(({ use }) => !use.waitsFor).map(({ use }) => use.id)));
</script>

<div class="turns">
  <h2>
    {view.round === 0 ? text(`${LANG}.Live.Outside`) : text(`${LANG}.Live.Round`, { round: `${view.round}` })}
  </h2>
  <div class="options">
    <label data-tooltip={text(`${LANG}.Setting.scope.Hint`)}>
      {text(`${LANG}.Setting.scope.Name`)}
      <select
        value={chosen.scope}
        onchange={({ currentTarget }) => {
          preferences.setScope(currentTarget.value as Scope);
        }}>
        {#each SCOPES as option (option)}
          <option value={option}>{text(`${LANG}.Setting.scope.Choice.${option}`)}</option>
        {/each}
      </select>
    </label>
    <details class="sections" data-tooltip={text(`${LANG}.Live.SectionsHint`)}>
      <summary>{text(`${LANG}.Live.Sections`)}</summary>
      <div>
        {#each sections as { id, label } (id)}
          <label>
            <input
              type="checkbox"
              checked={isShown(id)}
              onchange={({ currentTarget }) => {
                preferences.setSection(id, currentTarget.checked);
              }} />
            {label}
          </label>
        {/each}
      </div>
    </details>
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
    {#if view.round === 0}<p>{text(`${LANG}.Live.None`)}</p>{/if}
    {#if isShown(view.sections[0]?.id)}
      {#each view.outside as outside (outside.use.card)}
        <UsedActivity {outside} old={old.has(outside.use.id)} preferences={chosen} {text} />
      {/each}
    {/if}
    {#each view.combatants as combatant (combatant.id)}
      <CombatantTurn
        {combatant}
        preferences={chosen}
        onshow={(chart: string) => {
          preferences.setHidden(combatant.actor, chart, false);
        }}
        onbusy={(isBusy: boolean) => {
          if (isBusy) busy.add(combatant.id);
          else busy.delete(combatant.id);
        }}
        {text}
        bind:expanded={
          () => isOpen(combatant),
          shown => {
            if (shown !== isOpen(combatant)) expanded.set(combatant.id, shown);
          }
        } />
    {:else}
      {#if view.round > 0}<p>{text(`${LANG}.Live.Nobody`)}</p>{/if}
    {/each}
    {#if isShown(LASTING)}<LastingEffects lasting={view.lasting} preferences={chosen} {text} />{/if}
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

  .sections {
    position: relative;
  }

  .sections summary {
    cursor: pointer;
  }

  .sections div {
    position: absolute;
    z-index: 1;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    width: max-content;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--color-border, currentcolor);
    border-radius: 6px;
    background: var(--background, var(--color-cool-5, canvas));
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
