<script lang="ts">
  import type { ChangeSet, Localize } from '@mondarth/visualizer-api';
  import type { HouseRulesControl, SetChoice } from '@module/house-rules/settings';
  import { LANG } from '@module/lib/localize';

  interface Props {
    title: string;
    /** The sets, those that are on first, in the order in which they decide. */
    sets: readonly (Pick<SetChoice, 'isOn' | 'state'> & { set: ChangeSet })[];
    /** Turns them on and off. Left out for what is always on, and locked. */
    control?: HouseRulesControl;
    /** Whether they can be moved. Not where some are left out, as it would not be clear past what. */
    canMove?: boolean;
    /** The ID of the set that is looked at. */
    shown: string | undefined;
    text: Localize;
  }

  let { title, sets, control, canMove = false, shown = $bindable(), text }: Props = $props();

  const on = $derived(sets.filter(({ isOn }) => isOn).map(({ set }) => set.id));

  // What was used in a row that then moves. Browsers take the focus from what is moved.
  let used: HTMLElement | undefined;
  $effect(() => {
    if (sets.length === 0 || !used) return;
    const row = used.closest('li');
    if (used instanceof HTMLButtonElement && used.disabled) row?.querySelector('input')?.focus();
    else used.focus();
    used = undefined;
  });
</script>

<details open>
  <summary>{title}</summary>
  <ul>
    {#each sets as { set, isOn, state }, index (set.id)}
      <li>
        {#if control}
          <input
            type="checkbox"
            aria-label={text(set.label)}
            checked={isOn}
            onchange={({ currentTarget }) => {
              used = currentTarget;
              control.turn(set.id, currentTarget.checked);
            }} />
        {:else}
          <i class="fa-solid fa-lock" role="img" aria-label={text(`${LANG}.Editor.Locked`)}></i>
        {/if}
        <button
          type="button"
          class="name"
          aria-current={shown === set.id ? 'true' : undefined}
          onclick={() => {
            shown = set.id;
          }}>
          {text(set.label)}
        </button>
        {#if state}
          {@render mark(text(`${LANG}.Editor.Mark.${state}`))}
        {/if}
        {#if control && canMove && isOn && on.length > 1}
          {@render mover(control, set, on[index - 1], 'up')}
          {@render mover(control, set, on[index + 1], 'down')}
        {/if}
      </li>
    {:else}
      <li class="hint">{text(`${LANG}.Editor.None`)}</li>
    {/each}
  </ul>
</details>

{#snippet mark(what: string)}
  <i class="fa-solid fa-triangle-exclamation" role="img" aria-label={what} title={what}></i>
{/snippet}

{#snippet mover(moves: HouseRulesControl, set: ChangeSet, past: string | undefined, way: 'up' | 'down')}
  <button
    type="button"
    class="move"
    disabled={past === undefined}
    aria-label={text(`${LANG}.Editor.Move.${way}`, { set: text(set.label) })}
    onclick={({ currentTarget }) => {
      if (past === undefined) return;
      used = currentTarget;
      moves.swap(set.id, past);
    }}>
    <i class="fa-solid fa-chevron-{way}" aria-hidden="true"></i>
  </button>
{/snippet}

<style>
  summary {
    font-weight: bold;
    cursor: pointer;
  }

  ul {
    padding: 0;
    margin: 0.25rem 0 0.75rem;
    list-style: none;
  }

  li {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0 0.25rem;
    margin: 0;
  }

  .name {
    flex: 1;
    justify-content: start;
    min-width: 0;
    height: auto;
    min-height: 1.75rem;
    text-align: start;
    white-space: normal;
    background: none;
    border-color: transparent;
  }

  .name[aria-current] {
    font-weight: bold;
    border-color: var(--color-border, currentcolor);
  }

  .move {
    flex: none;
    width: 1.5rem;
    height: 1.5rem;
    min-height: 0;
    padding: 0;
  }
</style>
