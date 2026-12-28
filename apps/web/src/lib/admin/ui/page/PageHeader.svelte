<!-- The top of every admin screen: where you are, the one <h1>, a line on what the screen is for
     and the primary action in a fixed place (brief #56: the same spot on every screen). The path
     stands on the line of the title, so a screen starts one line higher and the title does not
     jump between a screen with a path and one without (admin-patterns.md, Page header). -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import Breadcrumb from './Breadcrumb.svelte';

  let {
    title,
    locale,
    breadcrumb,
    description,
    actions,
  }: {
    title: string;
    locale: string;
    breadcrumb?: readonly { label: string; href?: string | undefined }[] | undefined;
    description?: string | undefined;
    actions?: Snippet;
  } = $props();
</script>

<header class="ui-page-header">
  <div class="ui-page-title">
    <div>
      <div class="ui-page-heading">
        {#if breadcrumb?.length}<Breadcrumb {locale} items={breadcrumb} before={title} />{/if}
        <h1>{title}</h1>
      </div>
      {#if description}<p class="ui-lead">{description}</p>{/if}
    </div>
    {#if actions}<div class="ui-page-actions">{@render actions()}</div>{/if}
  </div>
</header>
