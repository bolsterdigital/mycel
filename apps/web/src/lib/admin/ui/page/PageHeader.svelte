<!-- The top of every admin screen: where you are, the one <h1>, a line on what the screen is for
     and the primary action in a fixed place (brief #56: the same spot on every screen). The path
     stands on the line of the title, so a screen starts one line higher and the title does not
     jump between a screen with a path and one without (admin-patterns.md, Page header). `info`
     is the ⓘ of a longer explanation, beside the title: on a list the explanation would cost a
     line above the first row. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import Breadcrumb from './Breadcrumb.svelte';

  let {
    title,
    locale,
    breadcrumb,
    description,
    info,
    actions,
  }: {
    title: string;
    locale: string;
    breadcrumb?: readonly { label: string; href?: string | undefined }[] | undefined;
    description?: string | undefined;
    /** A `HintButton` for what the screen is for, after the title. */
    info?: Snippet | undefined;
    actions?: Snippet;
  } = $props();
</script>

<header class="ui-page-header">
  <div class="ui-page-title">
    <div>
      <div class="ui-page-heading">
        {#if breadcrumb?.length}<Breadcrumb {locale} items={breadcrumb} before={title} />{/if}
        <h1 id="ui-page-title">{title}</h1>
        {#if info}{@render info()}{/if}
      </div>
      {#if description}<p class="ui-lead">{description}</p>{/if}
    </div>
    {#if actions}<div class="ui-page-actions">{@render actions()}</div>{/if}
  </div>
</header>
