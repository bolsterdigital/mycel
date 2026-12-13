<!-- Sub-navigation between the sections of one screen (settings per subject, tabs of an item).
     Each section has its own URL. An active editor can post its draft before navigation.
     Items wrap and the current section carries aria-current="page". -->
<script lang="ts">
  let {
    label,
    items,
    draftForm,
  }: {
    label: string;
    items: readonly { href: string; label: string; current?: boolean; leave?: string }[];
    draftForm?: string;
  } = $props();
</script>

<nav class="ui-subnav" aria-label={label}>
  <ul>
    {#each items as item (item.href)}
      <li>
        {#if draftForm && item.leave}
          {#if item.current}
            <span aria-current="page">{item.label}</span>
          {:else}
            <button type="submit" form={draftForm} name="leave" value={item.leave} formnovalidate>
              {item.label}
            </button>
          {/if}
        {:else}
          <a href={item.href} aria-current={item.current ? 'page' : undefined}>{item.label}</a>
        {/if}
      </li>
    {/each}
  </ul>
</nav>
