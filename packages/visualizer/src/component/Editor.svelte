<script lang="ts">
  import type { EditionSet } from '@mondarth/visualizer-api';
  import type { Known } from '@module/house-rules/describe';
  import { describeChange } from '@module/house-rules/describe';
  import type { HouseRulesControl, SetChoice } from '@module/house-rules/settings';
  import { LANG } from '@module/lib/localize';
  import SetContents from './SetContents.svelte';
  import SetList from './SetList.svelte';

  interface Props {
    control: HouseRulesControl;
    /** What describes the game system. It is only looked at. */
    editions: readonly EditionSet[];
    known: Known;
  }

  /** How wide the left side can be, in pixels. */
  const WIDTH = { least: 180, most: 600, step: 20 };

  const { control, editions, known }: Props = $props();
  const text = $derived(known.text);

  let sought = $state('');
  let isFolded = $state(false);
  let width = $state(280);
  let shown = $state<string>();

  const words = $derived(sought.trim().toLocaleLowerCase());
  /**
   * Tell whether a set has what is searched for: in its name, its description, or what it changes.
   * @param choice - The set
   * @param choice.set - What is in it
   * @returns Whether it does. Without a search, all do
   */
  const isFound = ({ set }: Pick<SetChoice, 'set'> | { set: EditionSet }): boolean =>
    words === '' ||
    [text(set.label), text(set.hint), ...set.changes.map(change => describeChange(change, known))].some(line =>
      line.toLocaleLowerCase().includes(words),
    );

  const sets = $derived(control.read());
  const system = $derived(editions.map(set => ({ set, isOn: true })));
  const groups = $derived([
    {
      title: text(`${LANG}.Editor.Mine`),
      sets: sets.filter(({ comesWith }) => comesWith === undefined),
      isLocked: false,
    },
    ...[...Map.groupBy(sets, ({ comesWith }) => comesWith)].flatMap(([from, those]) =>
      from === undefined
        ? []
        : [{ title: text(`${LANG}.Editor.From`, { module: from }), sets: those, isLocked: false }],
    ),
  ]);
  const found = $derived(groups.map(group => ({ ...group, sets: group.sets.filter(isFound) })));
  const foundSystem = $derived(system.filter(isFound));
  const nothingFound = $derived(
    words !== '' && foundSystem.length === 0 && found.every(group => group.sets.length === 0),
  );

  const choice = $derived(sets.find(({ set }) => set.id === shown));
  const opened = $derived(choice?.set ?? editions.find(({ id }) => id === shown));

  const resize = (to: number): void => {
    width = Math.min(WIDTH.most, Math.max(WIDTH.least, to));
  };
</script>

<div class="bar">
  <button
    type="button"
    aria-expanded={!isFolded}
    onclick={() => {
      isFolded = !isFolded;
    }}>
    <i class="fa-solid fa-table-columns" aria-hidden="true"></i>
    {text(`${LANG}.Editor.Sets`)}
  </button>
  <input
    type="search"
    aria-label={text(`${LANG}.Editor.Search`)}
    placeholder={text(`${LANG}.Editor.Search`)}
    bind:value={sought}
    oninput={() => {
      // What is found would not be seen otherwise.
      isFolded = false;
    }} />
</div>
<div class="panes">
  {#if !isFolded}
    <nav aria-label={text(`${LANG}.Editor.Sets`)} style:width="{width}px">
      {#each found as { title, sets: those } (title)}
        {#if words === '' || those.length > 0}
          <SetList {title} sets={those} {control} canMove={words === ''} bind:shown {text} />
        {/if}
      {/each}
      {#if foundSystem.length > 0}
        <SetList title={text(`${LANG}.Editor.System`)} sets={foundSystem} bind:shown {text} />
      {/if}
      {#if nothingFound}<p role="status">{text(`${LANG}.Editor.NothingFound`)}</p>{/if}
    </nav>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div
      class="divider"
      role="separator"
      aria-orientation="vertical"
      aria-label={text(`${LANG}.Editor.Resize`)}
      aria-valuenow={width}
      aria-valuemin={WIDTH.least}
      aria-valuemax={WIDTH.most}
      tabindex="0"
      onpointerdown={event => {
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onpointermove={({ currentTarget, pointerId, movementX }) => {
        if (currentTarget.hasPointerCapture(pointerId)) resize(width + movementX);
      }}
      onkeydown={event => {
        const by = { ArrowLeft: -WIDTH.step, ArrowRight: WIDTH.step }[event.key];
        if (by === undefined) return;
        // Foundry would move the scene or a token.
        event.preventDefault();
        event.stopPropagation();
        resize(width + by);
      }}>
    </div>
  {/if}
  <section class="middle" aria-label={text(`${LANG}.Editor.Opened`)}>
    {#if opened}
      <h1>{text(opened.label)}</h1>
      {#if choice?.journal !== undefined}
        <p class="hint">{text(`${LANG}.HouseRules.InJournal`, { journal: choice.journal })}</p>
      {:else if choice?.comesWith !== undefined}
        <p class="hint">{text(`${LANG}.HouseRules.FromModule`, { module: choice.comesWith })}</p>
      {/if}
      {#if choice?.state}
        <p role="status">
          <i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>
          {text(`${LANG}.HouseRules.State.${choice.state}`)}
        </p>
      {/if}
      {#if choice?.state === 'changed'}
        <button
          type="button"
          class="apply"
          onclick={() => {
            control.apply(opened.id);
          }}>
          {text(`${LANG}.HouseRules.Apply`)}
        </button>
      {/if}
      <SetContents set={opened} {known} />
    {:else}
      <p>{text(`${LANG}.HouseRules.Hint`)}</p>
      <p>{text(`${LANG}.Editor.Order`)}</p>
    {/if}
  </section>
</div>

<style>
  .bar {
    display: flex;
    flex: none;
    gap: 0.5rem;
  }

  .bar button {
    flex: none;
    width: auto;
  }

  .panes {
    display: flex;
    flex: 1;
    min-height: 0;
  }

  nav {
    flex: none;
    max-width: 70%;
    overflow-y: auto;
  }

  .divider {
    flex: none;
    width: 5px;
    margin: 0 0.35rem;
    cursor: col-resize;
    background: var(--color-border, currentcolor);
    border-radius: 3px;
    opacity: 0.5;
    touch-action: none;
  }

  .divider:hover,
  .divider:focus-visible {
    opacity: 1;
  }

  .middle {
    flex: 1;
    min-width: 0;
    overflow-y: auto;
  }

  /* Foundry's are made for the pages of a book. */
  .middle h1 {
    font-size: var(--font-size-28, 1.75rem);
  }

  .middle :global(h2) {
    margin-top: 0.75rem;
    font-size: var(--font-size-18, 1.125rem);
  }

  .apply {
    width: auto;
  }
</style>
