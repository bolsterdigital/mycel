<!-- One sentence about what waits and the one link to the screen that does it, in the card of a
     table (admin-patterns.md, Action line): the examples a new site still has, above the list they
     stand in. It goes once there is nothing left to do. The link is an outlined button, because
     the filled one is the action of the screen itself; under a long sentence it takes a line of
     its own, whole. Rejected: a Notice (the answer to an action, whose status colour would stand
     above a list for weeks) and a StatusLine (a state with nothing to do about it). -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import Button from '../display/Button.svelte';

  let {
    href,
    action,
    children,
  }: {
    href: string;
    /** The link's label: "Clear the examples". */
    action: string;
    children: Snippet;
  } = $props();
</script>

<div class="ui-action-line">
  <p>{@render children()}</p>
  <Button variant="secondary" {href}>{action}</Button>
</div>
