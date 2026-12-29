<!-- One row of `Rows`: what it is, its state and the time at the end, both muted; below 36rem they
     stack. `block` is for a row that holds more than those three (a stuck task with its error and
     actions): its children stand under each other. Any other attribute lands on the <li>. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLLiAttributes } from 'svelte/elements';

  let {
    block = false,
    state,
    time,
    children,
    ...rest
  }: Omit<HTMLLiAttributes, 'class' | 'children'> & {
    block?: boolean;
    state?: Snippet | undefined;
    time?: Snippet | undefined;
    children: Snippet;
  } = $props();
</script>

<li {...rest} class={['ui-row', block && 'block']}>
  {#if block}{@render children()}{:else}<span class="ui-row-what">{@render children()}</span
    >{#if state}<span class="ui-row-state">{@render state()}</span>{/if}{#if time}<span
        class="ui-row-time">{@render time()}</span
      >{/if}{/if}
</li>
