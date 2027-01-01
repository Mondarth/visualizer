<script lang="ts">
  import type { Localize } from '@module/lib/localize';
  import { LANG } from '@module/lib/localize';
  import type { Ruling } from '@module/outside/rules';
  import type { ItemRulingControl } from '@module/outside/settings';

  interface Props {
    control: ItemRulingControl;
    text: Localize;
  }

  const { control, text }: Props = $props();

  const rulings = $derived(control.read());
</script>

{#snippet choice(label: string, ruling: Ruling | undefined, choose: (ruling: Ruling | undefined) => void)}
  <label>
    {label}
    <select
      value={ruling ?? ''}
      onchange={({ currentTarget }) => {
        choose((currentTarget.value || undefined) as Ruling | undefined);
      }}>
      <option value="">{text(`${LANG}.Outside.ByRule`)}</option>
      <option value="allowed">{text(`${LANG}.Outside.Always`)}</option>
      <option value="forbidden">{text(`${LANG}.Outside.Never`)}</option>
    </select>
  </label>
{/snippet}

<details>
  <summary>{text(`${LANG}.Outside.ItemTitle`)}</summary>
  {#if rulings.hasOwn}{@render choice(text(`${LANG}.Outside.OwnItem`), rulings.own, control.setOwn)}{/if}
  {@render choice(text(`${LANG}.Outside.EveryItem`), rulings.general, control.setGeneral)}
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

  select {
    width: auto;
  }
</style>
