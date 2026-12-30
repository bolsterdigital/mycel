<!-- The fields of a text without the writing surface: in the format bar, where the style control
     stands once the editor runs. Not a Fold: it shares one slot of that bar with the style control,
     which the editor puts over it, so it has the bar's look and stays measured while hidden. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from '../Icon.svelte';

  let {
    label,
    hidden,
    open,
    children,
  }: { label: string; hidden: boolean; open: boolean; children: Snippet } = $props();
</script>

<details
  class="writing-native"
  data-native-article
  {hidden}
  aria-hidden={hidden ? 'true' : undefined}
  {open}
>
  <summary><Icon name="chevron-down" /><span>{label}</span></summary>
  {@render children()}
</details>

<style>
  /* The native disclosure fills the style control's intrinsic grid slot. It remains measured
     but inert after enhancement; the live select then fills exactly that same space. */
  .writing-native > summary {
    display: flex;
    align-items: center;
    gap: var(--space-0);
    min-block-size: var(--tap);
    padding-inline: 0.35em;
    border: var(--border-width) solid transparent;
    border-radius: var(--radius);
    color: var(--color-link);
    font: inherit;
    font-weight: 600;
    white-space: normal;
    hyphens: manual;
    list-style: none;
    cursor: pointer;
  }
  .writing-native > summary :global(svg) {
    flex-shrink: 0;
  }
  .writing-native > summary span {
    min-inline-size: 0;
    overflow-wrap: normal;
  }
  .writing-native > summary::-webkit-details-marker {
    display: none;
  }
  .writing-native[hidden] {
    display: block;
    visibility: hidden;
  }
</style>
