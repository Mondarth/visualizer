<script lang="ts">
  import type { Localize } from '@module/lib/localize';
  import { LANG } from '@module/lib/localize';
  import type { CombatantView } from '@module/live/live-turns';
  import type { TurnPreferences } from '@module/live/preferences';
  import type { Spent } from '@module/live/turn-state';
  import type { AttackWay } from '@module/model/attribute-attacks';
  import { conditionalRegions2024, reaction2024 } from '@module/model/definitions/turn-2024';
  import type { Wait } from '@module/model/definition';
  import AccessPanel from './AccessPanel.svelte';
  import TurnDiagrams from './TurnDiagrams.svelte';

  interface Props {
    combatant: CombatantView;
    preferences: TurnPreferences;
    text: Localize;
    /** Shows a chart again that the user hid. */
    onshow: (chart: string) => void;
    expanded: boolean;
  }

  let { combatant, preferences, text, onshow, expanded = $bindable() }: Props = $props();

  const { state: turn, current, name, targets, access } = $derived(combatant);

  const bonusAction = $derived.by(() => {
    const label = text(`${LANG}.Turn.BonusAction`);
    if (turn.accessible.has('bonus')) return [{ id: 'bonus', label, ...standing(turn.budgets.bonusAction) }];
    if (preferences.hideInaccessible) return [];
    return [{ id: 'bonus', label, kind: 'spent', words: text(`${LANG}.Live.Unavailable`) }];
  });
  // What the diagram leaves out, with what the combatant lacks for it.
  const lacking = $derived(
    preferences.hideInaccessible
      ? conditionalRegions2024
          .filter(({ id }) => !turn.accessible.has(id))
          .map(({ id, label, feature, needs }) => {
            const title = text(label);
            const reason =
              feature === undefined
                ? text(`${LANG}.Lacks.${needs ?? ''}`)
                : text(`${LANG}.Lacks.Feature`, { feature: title });
            return { id, title, reason };
          })
      : [],
  );
  // What the user left out, unless it is missing anyway.
  const chosen = $derived(
    [...combatant.wholeMachine.nodes, { ...reaction2024, id: 'reaction' }]
      .filter(({ id }) => preferences.hiddenCharts[combatant.actor]?.includes(id) && !lacking.some(o => o.id === id))
      .map(({ id, label }) => ({ id, title: text(label) })),
  );
  const leftOut = $derived(lacking.length + chosen.length);
  const budgets = $derived([
    { id: 'action', label: text(`${LANG}.Turn.Action`), ...standing(turn.budgets.action) },
    ...bonusAction,
    { id: 'reaction', label: text(`${LANG}.Turn.Reaction`), ...standing(turn.budgets.reaction) },
  ]);

  /**
   * Say how a budget stands.
   * @param spent - The budget
   * @returns A class to colour it by, and words for whoever cannot tell the colours apart
   */
  function standing(spent: Spent): { kind: string; words: string } {
    const { min, max, of } = spent;
    if (turn.incapacitated && min < of) return { kind: 'spent', words: text(`${LANG}.Live.Unavailable`) };
    if (of > 1 || min > of) {
      const count = min === max ? `${min}` : `${min}–${max}`;
      const words = text(`${LANG}.Live.Over`, { spent: count, of: `${of}` });
      return { kind: min > of ? 'over' : min === of ? 'spent' : 'available', words };
    }
    if (min >= of) return { kind: 'spent', words: text(`${LANG}.Live.Spent`) };
    if (max >= of) return { kind: 'maybe', words: text(`${LANG}.Live.Maybe`) };
    return { kind: 'available', words: text(`${LANG}.Live.Available`) };
  }

  /**
   * Name every way an attack could have been made.
   * @param ways - The ways
   * @returns The description
   */
  function describeWays(ways: AttackWay[]): string {
    if (ways.length === 0) return text(`${LANG}.Live.Unexplained`);
    return ways
      .map(({ grant, modifier, verified }) => {
        const way = [grant, ...(modifier === undefined ? [] : [modifier])]
          .map(id => text(`${LANG}.Grant.${id}`))
          .join(' + ');
        return verified ? way : text(`${LANG}.Live.Unverified`, { way });
      })
      .join(` ${text(`${LANG}.Live.Or`)} `);
  }

  const describeWait = ({ role, for: what }: Wait): string =>
    text(`${LANG}.Wait.${what}`, { role: role === 'source' ? name : text(`${LANG}.Role.target`) });

  const describeLongAction = ({ name: used, taken, of }: NonNullable<CombatantView['longAction']>): string =>
    text(`${LANG}.LongAction.Turn`, {
      name: used ?? text(`${LANG}.Live.Private`),
      turn: `${taken}`,
      of: `${of}`,
    });

  const left = $derived.by(() => {
    if (!turn.attacksLeft) return undefined;
    const { min, max } = turn.attacksLeft;
    return text(`${LANG}.Live.AttacksLeft`, { count: min === max ? `${min}` : `${min}–${max}` });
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
        {#each lacking as { id, title, reason } (id)}
          <li><strong>{title}</strong>: {reason}</li>
        {/each}
      </ul>
    </details>
  {/if}

  {#if combatant.longAction}
    <p class="long-action">{describeLongAction(combatant.longAction)}</p>
  {/if}

  {#if current && left}<p>{left}</p>{/if}

  {#if turn.extras.length > 0}
    <h3>{text(`${LANG}.Live.Extras`)}</h3>
    <ul>
      {#each turn.extras as { grant, state: standingOf, certainty } (grant)}
        <li>{text(`${LANG}.Grant.${grant}`)}: {text(`${LANG}.Live.Extra.${standingOf}.${certainty}`)}</li>
      {/each}
    </ul>
  {/if}

  <h3>{text(`${LANG}.Live.Uses`)}</h3>
  <ol>
    {#each turn.uses as { id, name: used, ways, ownTurn, waitsFor } (id)}
      <li>
        <strong>{used ?? text(`${LANG}.Live.Private`)}</strong>
        {#if targets.get(id)?.length}
          {text(`${LANG}.Live.Against`, { targets: targets.get(id)?.join(', ') ?? '' })}
        {/if}
        {#if !ownTurn}<em>({text(`${LANG}.Live.OffTurn`)})</em>{/if}
        {#if ways}<span class="ways">– {describeWays(ways)}</span>{/if}
        {#if waitsFor}<span class="wait">{describeWait(waitsFor)}</span>{/if}
      </li>
    {:else}
      <li class="nothing">{text(`${LANG}.Live.Nothing`)}</li>
    {/each}
  </ol>

  {#if access}<AccessPanel control={access} {text} />{/if}

  <div class="diagrams"><TurnDiagrams {combatant} {preferences} {text} /></div>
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
