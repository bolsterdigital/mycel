<!-- A short list whose rows are read, not compared, in one white card: waiting work, the latest
     actions, the steps of a launch. Its children are `Row`s. `ordered` is for a list whose order
     says something, such as latest first. Rejected: Table (no columns to compare or sort). -->
<script lang="ts">
  import type { Snippet } from 'svelte';

  let { ordered = false, children }: { ordered?: boolean; children: Snippet } = $props();
</script>

<svelte:element this={ordered ? 'ol' : 'ul'} class="ui-rows">{@render children()}</svelte:element>
