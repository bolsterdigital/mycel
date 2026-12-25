<!-- The opening of a page in the frame layout (ADR 025, amended 2026-12-25): the title on the frame
     and what introduces the page, its lead or an event's when and where, on the start of the right
     half, at one height. Under 60rem they stand under each other (theme/layout/wide-page.css). The
     HTML order is that of every page: title first. Rejected: placing the two without an element
     around them, for which `.page` would have to be a grid (theme/layout/frame.css says why not). -->
<script lang="ts">
  import type { Snippet } from 'svelte';

  let { title, children }: { title: string; children?: Snippet | undefined } = $props();
</script>

<header class="page-opening">
  <h1>{title}</h1>
  {#if children}<div class="page-opening-text">{@render children()}</div>{/if}
</header>
