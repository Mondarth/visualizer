<script lang="ts">
  import { SvelteSet } from 'svelte/reactivity';

  import type { Localize } from '@module/lib/localize';
  import { LANG } from '@module/lib/localize';
  import type { MachineDefinition } from '@module/model/definition';
  import type { AccessControl } from '@module/access/access';
  import { createDescriber } from '@module/diagram/describe';
  import type { ItemRulingControl } from '@module/outside/settings';
  import AccessPanel from './AccessPanel.svelte';
  import ItemRulingPanel from './ItemRulingPanel.svelte';
  import StateDiagram from './StateDiagram.svelte';

  /** An activity, described. */
  interface Described {
    id: string;
    name: string;
    machines: MachineDefinition[];
    /** What to know of its diagrams. */
    note?: string;
  }

  interface Props {
    activities: Described[];
    /** Who may see the item's diagrams, for a GM to decide. */
    access?: AccessControl | undefined;
    /** Whether it may be used outside combat, for a GM to decide. */
    ruling?: ItemRulingControl | undefined;
    text: Localize;
  }

  const { activities, access, ruling, text }: Props = $props();

  let chosen = $state<string>();
  const activity = $derived(activities.find(({ id }) => id === chosen) ?? activities[0]);
  // By label, so that hiding what happens to the targets still holds after choosing another activity.
  const collapsed = new SvelteSet<string>();
  const describer = $derived(createDescriber(activity?.machines ?? [], text));
</script>

<div class="diagrams">
  {#if activities.length > 1}
    <label>
      {text(`${LANG}.Diagram.Activity`)}
      <select value={activity?.id} onchange={({ currentTarget }) => (chosen = currentTarget.value)}>
        {#each activities as { id, name } (id)}
          <option value={id}>{name}</option>
        {/each}
      </select>
    </label>
  {/if}

  {#if access}<AccessPanel control={access} {text} />{/if}
  {#if ruling}<ItemRulingPanel control={ruling} {text} />{/if}

  {#if activity?.note}<p class="note">{activity.note}</p>{/if}

  {#each activity?.machines ?? [] as definition (definition.id)}
    <StateDiagram
      {definition}
      {describer}
      {text}
      bind:expanded={
        () => !collapsed.has(definition.label),
        shown => {
          if (shown) collapsed.delete(definition.label);
          else collapsed.add(definition.label);
        }
      } />
  {/each}
</div>

<style>
  .diagrams {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 0.75rem;
    min-height: 0;
    overflow-y: auto;
    container-type: size;
  }

  .note {
    flex: none;
    margin: 0;
  }

  label {
    display: flex;
    flex: none;
    align-items: center;
    gap: 0.5rem;
  }
</style>
