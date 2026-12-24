<!-- Only a POST from the editor supplies a draft. The native saved-preview link remains the
     keyboard and no-JavaScript route. Block wrappers carry ids solely for click-to-edit. -->
<script lang="ts">
  import Blocks from '#lib/blocks/Blocks.svelte';
  import CampaignLayout from '#lib/blocks/CampaignLayout.svelte';
  import Intro from '#lib/blocks/Intro.svelte';
  import SiteFooter from '#lib/components/SiteFooter.svelte';
  import SiteHeader from '#lib/components/SiteHeader.svelte';
  import { ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const t = $derived(ui(form?.admin ?? data.admin));
</script>

<svelte:head>
  {#if form?.dropCap && form.intro.article?.initial}<script
      type="module"
      src="/_site/article-initial.js"
    ></script>{/if}
  {#if form?.model}
    {#each form.theme.preload as font (font)}
      <link rel="preload" href={font} as="font" type="font/woff2" crossorigin="anonymous" />
    {/each}
    <link rel="stylesheet" href={form.theme.href} />
    <title>{t('admin.content.preview.live')}: {form.model.title}</title>
  {/if}
</svelte:head>

{#if form?.model}
  <aside class="preview-banner" lang={form.admin} aria-labelledby="preview-banner">
    <h2 id="preview-banner">{t('admin.content.preview.live')}</h2>
    {#if form.issues.length}
      <p>{t('admin.content.preview.issues')}</p>
      <ul>
        {#each form.issues as path (path)}<li><code>{path}</code></li>{/each}
      </ul>
    {/if}
  </aside>
  <SiteHeader chrome={form.chrome} locale={form.locale} />
  <!-- `data-live-preview-rendered`: the editor shows this frame only once it carries the mark, so
       a refused draft (an error page) never replaces the last good image (#66 PR 6d). -->
  <main
    class="page"
    data-layout={form.model.layout}
    data-drop-cap={form.dropCap && !form.intro.article ? '' : undefined}
    data-measure-initial={form.dropCap && form.intro.article?.initial ? '' : undefined}
    data-live-preview-rendered
  >
    {#snippet blocks()}
      <Blocks
        model={form.model}
        preview={form.formNote}
        campaignNotes={form.campaignNotes}
        selectable
        eagerFirstImage={!form.intro.hero}
      />
    {/snippet}
    {#if form.model.campaign}
      <CampaignLayout
        campaign={form.model.campaign}
        intro={form.intro}
        model={form.model}
        preview={form.formNote}
        note={form.model.campaign.diagnosis
          ? form.campaignNotes.form[form.model.campaign.diagnosis]
          : null}>{@render blocks()}</CampaignLayout
      >
    {:else}
      <Intro intro={form.intro} model={form.model} />
      {@render blocks()}
    {/if}
  </main>
  <SiteFooter chrome={form.chrome} credit={form.credit} locale={form.locale} />
  <script type="module" src="/_admin/live-preview-child.js"></script>
{:else}
  <main class="page"><h1>{t('admin.content.preview.live')}</h1></main>
{/if}
