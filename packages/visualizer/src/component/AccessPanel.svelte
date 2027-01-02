<script lang="ts">
  import type { Localize } from '@mondarth/visualizer-api';
  import type { AccessControl } from '@module/access/access';
  import { LANG } from '@module/lib/localize';

  interface Props {
    control: AccessControl;
    text: Localize;
  }

  const { control, text }: Props = $props();

  const players = $derived(control.read());
</script>

<details>
  <summary>{text(`${LANG}.Access.Title`)}</summary>
  {#each players as { id, name, reason } (id)}
    <label>
      <input
        type="checkbox"
        checked={reason !== undefined}
        disabled={reason === 'ownership' || reason === 'inherited'}
        onchange={({ currentTarget }) => void control.set(id, currentTarget.checked)} />
      {name}
      {#if reason && reason !== 'granted'}<em>({text(`${LANG}.Access.${reason}`)})</em>{/if}
    </label>
  {:else}
    <p>{text(`${LANG}.Access.NoPlayers`)}</p>
  {/each}
</details>

<style>
  details {
    flex: none;
  }

  summary {
    cursor: pointer;
  }

  label {
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }

  p {
    margin: 0;
  }
</style>
