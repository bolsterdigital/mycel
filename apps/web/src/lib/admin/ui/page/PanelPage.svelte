<!-- A screen with a list on which one item at a time is open (admin-patterns.md, Panel). With a
     `panel` the list keeps the left side and the panel takes the right one from the bar to the foot
     of the window; on a narrow screen the panel stands in the place of the list. Nothing lies over
     anything, so both stay usable and there is no focus trap. Without a `panel` it is a plain page.
     Rejected: the editor inside the list, which pushes the other rows and its own Save out of
     sight, and a dialog, which covers the list someone works through. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import './panel.css';

  let {
    class: extra,
    panel,
    children,
  }: {
    class?: string | undefined;
    /** The open item, usually a `<form class="ui-panel">` around a `Panel`. */
    panel?: Snippet | undefined;
    children: Snippet;
  } = $props();
</script>

<main class={['page admin', panel && 'ui-panel-page', extra]}>
  {#if panel}
    <div class="ui-panel-list">{@render children()}</div>
    {@render panel()}
  {:else}
    {@render children()}
  {/if}
</main>
