<script lang="ts">
  import type { TurnBudget } from '@module/api/turns';
  import { inOwnTurn } from '@module/live/record';
  import type { Localize } from '@module/lib/localize';
  import { LANG } from '@module/lib/localize';
  import type { CombatantView } from '@module/live/live-turns';
  import type { TurnPreferences } from '@module/live/preferences';
  import type { Wait } from '@module/model/definition';
  import AccessPanel from './AccessPanel.svelte';
  import TurnDiagrams from './TurnDiagrams.svelte';

  interface Props {
    combatant: CombatantView;
    preferences: TurnPreferences;
    text: Localize;
    /** Shows a chart again that the user hid. */
    onshow: (chart: string) => void;
    /** Told whether something that is being used, or was until recently, is drawn. */
    onbusy: (busy: boolean) => void;
    expanded: boolean;
  }

  let { combatant, preferences, text, onshow, onbusy, expanded = $bindable() }: Props = $props();

  const { turn, uses, current, name, targets, access } = $derived(combatant);

  // What the diagrams leave out, with what the combatant lacks for it.
  const lacking = $derived(preferences.hideInaccessible ? turn.missing : []);
  // What the user left out, unless it is missing anyway.
  const chosen = $derived(
    turn.charts
      .flatMap(({ id, whole }) => [...whole.nodes, { id, label: whole.label }])
      .filter(({ id }) => preferences.hiddenCharts[combatant.actor]?.includes(id) && !lacking.some(o => o.id === id))
      .map(({ id, label }) => ({ id, title: text(label) })),
  );
  const leftOut = $derived(lacking.length + chosen.length);
  const budgets = $derived(
    turn.budgets
      .filter(({ useless }) => !useless || !preferences.hideInaccessible)
      .map(budget => ({ id: budget.id, label: budget.label, ...standing(budget) })),
  );

  /**
   * Say how a budget stands.
   * @param budget - The budget
   * @returns A class to colour it by, and words for whoever cannot tell the colours apart
   */
  function standing(budget: TurnBudget): { kind: string; words: string } {
    const { min, max, of, useless, barred } = budget;
    if (useless || (barred && min < of)) return { kind: 'spent', words: text(`${LANG}.Live.Unavailable`) };
    if (of > 1 || min > of) {
      const count = min === max ? `${min}` : `${min}–${max}`;
      const words = text(`${LANG}.Live.Over`, { spent: count, of: `${of}` });
      return { kind: min > of ? 'over' : min === of ? 'spent' : 'available', words };
    }
    if (min >= of) return { kind: 'spent', words: text(`${LANG}.Live.Spent`) };
    if (max >= of) return { kind: 'maybe', words: text(`${LANG}.Live.Maybe`) };
    return { kind: 'available', words: text(`${LANG}.Live.Available`) };
  }

  const describeWait = ({ role, for: what }: Wait): string =>
    text(`${LANG}.Wait.${what}`, { role: role === 'source' ? name : text(`${LANG}.Role.target`) });

  const describeLongAction = ({
    name: used,
    taken,
    of,
    underway,
    complete,
  }: NonNullable<CombatantView['longAction']>): string =>
    text(`${LANG}.LongAction.${underway || complete ? 'Turn' : 'Broken'}`, {
      name: used ?? text(`${LANG}.Live.Private`),
      turn: `${taken}`,
      of: `${of}`,
    });
</script>

<details class={{ current }} data-actor={combatant.actor} bind:open={expanded}>
  <summary>
    <span class="name">{name}</span>
    {#if current}<span class="now">{text(`${LANG}.Live.Current`)}</span>{/if}
    <ul class="budgets">
      {#each budgets as { id, label, kind, words } (id)}
        <li class={kind}>{label}: {words}</li>
      {/each}
    </ul>
  </summary>

  {#if leftOut > 0}
    <details class="left-out">
      <summary>{text(`${LANG}.Live.Hidden`, { count: `${leftOut}` })}</summary>
      <ul>
        {#each chosen as { id, title } (id)}
          <li>
            <strong>{title}</strong>: {text(`${LANG}.Live.HiddenByPlayer`)}
            <button
              type="button"
              class="show"
              aria-label={text(`${LANG}.Live.ShowChart`, { name: title })}
              onclick={() => {
                onshow(id);
              }}>
              {text(`${LANG}.Live.Show`)}
            </button>
          </li>
        {/each}
        {#each lacking as { id, label, reason } (id)}
          <li><strong>{label}</strong>: {reason}</li>
        {/each}
      </ul>
    </details>
  {/if}

  {#if combatant.longAction}
    <p class="long-action">{describeLongAction(combatant.longAction)}</p>
  {/if}

  {#each turn.notes as note (note)}<p>{note}</p>{/each}

  {#each turn.lists as { title, lines } (title)}
    <h3>{title}</h3>
    <ul>
      {#each lines as { label, value } (label)}
        <li>{label}: {value}</li>
      {/each}
    </ul>
  {/each}

  <h3>{text(`${LANG}.Live.Uses`)}</h3>
  <ol>
    {#each uses as use (use.id)}
      <li>
        <strong>{use.name ?? text(`${LANG}.Live.Private`)}</strong>
        {#if targets.get(use.id)?.length}
          {text(`${LANG}.Live.Against`, { targets: targets.get(use.id)?.join(', ') ?? '' })}
        {/if}
        {#if !inOwnTurn(use)}<em>({text(`${LANG}.Live.OffTurn`)})</em>{/if}
        {#if turn.ways.has(use.id)}<span class="ways">– {turn.ways.get(use.id)}</span>{/if}
        {#if use.waitsFor}<span class="wait">{describeWait(use.waitsFor)}</span>{/if}
      </li>
    {:else}
      <li class="nothing">{text(`${LANG}.Live.Nothing`)}</li>
    {/each}
  </ol>

  {#if access}<AccessPanel control={access} {text} />{/if}

  <div class="diagrams"><TurnDiagrams {combatant} {preferences} {text} {onbusy} /></div>
</details>

<style>
  details {
    flex: none;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--color-border, currentcolor);
    border-radius: 6px;
  }

  .current {
    border-color: var(--color-level-warning, currentcolor);
  }

  summary {
    cursor: pointer;
  }

  .name {
    font-weight: bold;
  }

  .now {
    margin-left: 0.5rem;
    font-style: italic;
  }

  h3 {
    margin: 0.5rem 0 0.25rem;
    font-size: 1em;
  }

  p {
    margin: 0.5rem 0 0;
  }

  .budgets {
    display: flex;
    flex-wrap: wrap;
    gap: 0.35rem;
    margin: 0.35rem 0 0;
    padding: 0;
    list-style: none;
  }

  .budgets li {
    margin: 0;
    padding: 0.1rem 0.5rem;
    border: 1px solid currentcolor;
    border-radius: 1rem;
  }

  .spent {
    opacity: 0.6;
  }

  .maybe {
    border-style: dashed;
  }

  .over {
    border-color: var(--color-level-error, currentcolor);
  }

  ol {
    margin: 0 0 0.75rem;
  }

  .left-out {
    margin-top: 0.5rem;
  }

  .left-out ul {
    margin: 0.25rem 0 0;
  }

  .show {
    display: inline-block;
    width: auto;
    min-height: 0;
    margin: 0 0 0 0.35rem;
    padding: 0 0.5rem;
    line-height: 1.4;
  }

  .diagrams {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    margin-top: 0.5rem;
  }

  .nothing {
    list-style: none;
  }

  .wait {
    display: block;
    color: var(--color-level-warning, currentcolor);
    font-style: italic;
  }
</style>
