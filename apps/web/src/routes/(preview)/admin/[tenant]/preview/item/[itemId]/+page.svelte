<!-- The preview of one revision (TODO #11 A1): a banner that says what this is and what is not
     ready yet, in the admin's language, then the page exactly as the site renders it. Forms are
     shown but do not post. -->
<script lang="ts">
  import Blocks from '#lib/blocks/Blocks.svelte';
  import CampaignLayout from '#lib/blocks/CampaignLayout.svelte';
  import Intro from '#lib/blocks/Intro.svelte';
  import SiteFooter from '#lib/components/SiteFooter.svelte';
  import SiteHeader from '#lib/components/SiteHeader.svelte';
  import { fill, ui } from '../../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.admin));
</script>

<svelte:head>
  {#if data.dropCap && data.intro.article?.initial}<script
      type="module"
      src="/_site/article-initial.js"
    ></script>{/if}
  {#each data.theme.preload as font (font)}
    <link rel="preload" href={font} as="font" type="font/woff2" crossorigin="anonymous" />
  {/each}
  <link rel="stylesheet" href={data.theme.href} />
  <title>{t('admin.content.preview.title')}: {data.model.title}</title>
</svelte:head>

<aside class="preview-banner" lang={data.admin} aria-labelledby="preview-banner">
  <h2 id="preview-banner">
    {t('admin.content.preview.title')}:
    <span class="preview-kind">{t(`admin.content.preview.kind.${data.revision.kind}`)}</span>
  </h2>
  <p>
    {fill(
      t(
        data.revision.kind === 'live'
          ? 'admin.content.preview.liveRevision'
          : data.revision.kind === 'draft'
            ? 'admin.content.preview.latest'
            : 'admin.content.preview.older'
      ),
      { when: data.revision.when, who: data.revision.who, locale: data.locale }
    )}
  </p>
  {#if data.issues.length}
    <p>{t('admin.content.preview.issues')}</p>
    <ul>
      {#each data.issues as path (path)}<li><code>{path}</code></li>{/each}
    </ul>
  {/if}
  <p><a href={data.edit}>{t('admin.content.preview.edit')}</a></p>
</aside>
<SiteHeader chrome={data.chrome} locale={data.locale} />

<main
  class="page"
  data-layout={data.model.layout}
  data-drop-cap={data.dropCap && !data.intro.article ? '' : undefined}
  data-measure-initial={data.dropCap && data.intro.article?.initial ? '' : undefined}
>
  {#snippet blocks()}
    <Blocks
      model={data.model}
      preview={data.formNote}
      campaignNotes={data.campaignNotes}
      eagerFirstImage={!data.intro.hero}
    />
  {/snippet}
  {#if data.model.campaign}
    <CampaignLayout
      campaign={data.model.campaign}
      intro={data.intro}
      model={data.model}
      preview={data.formNote}
      note={data.model.campaign.diagnosis
        ? data.campaignNotes.form[data.model.campaign.diagnosis]
        : null}>{@render blocks()}</CampaignLayout
    >
  {:else}
    <Intro intro={data.intro} model={data.model} />
    {@render blocks()}
  {/if}
</main>
<SiteFooter chrome={data.chrome} credit={data.credit} locale={data.locale} />
