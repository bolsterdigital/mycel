<!-- Where this screen sits: an ordered list in a labelled nav; the last item is the current page,
     marked with aria-current and not a link. In a page header (`before`) the path stands on the
     line of the title and ends at it: the last item, when it only repeats that title, stays for
     a screen reader and is not drawn twice. -->
<script lang="ts">
  import { ui } from '../../../../i18n/index.js';

  let {
    locale,
    items,
    before,
  }: {
    locale: string;
    items: readonly { label: string; href?: string | undefined }[];
    /** The title this path leads up to, on the same line. */
    before?: string | undefined;
  } = $props();

  const t = $derived(ui(locale));
</script>

<nav
  class={['ui-breadcrumb', before !== undefined && 'lead']}
  aria-label={t('admin.ui.breadcrumb')}
>
  <ol>
    {#each items as item, i (i)}
      <li class={[i === items.length - 1 && item.label === before && 'ui-visually-hidden']}>
        {#if item.href && i < items.length - 1}
          <a href={item.href}>{item.label}</a>
        {:else}
          <span aria-current="page">{item.label}</span>
        {/if}
      </li>
    {/each}
  </ol>
</nav>
