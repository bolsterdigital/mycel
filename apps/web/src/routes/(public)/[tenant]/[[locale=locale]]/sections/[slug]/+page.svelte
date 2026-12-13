<!-- A section is a public archive with ordinary links. Rejected: an embedded subscribe widget
     that adds third-party requests and needs JavaScript just to show a link. Following by mail
     (MY-318) is the section's own signup form below the links, a native form like any other;
     after a post the form's own thank-you takes its place. -->
<script lang="ts">
  import ArticleCard from '#lib/blocks/ArticleCard.svelte';
  import Blocks from '#lib/blocks/Blocks.svelte';
  import Picture from '#lib/blocks/Picture.svelte';
  import Credit from '#lib/blocks/Credit.svelte';
  import { IMAGE_SIZES } from '#lib/blocks/sizes.js';
  import { blockCopy } from '#lib/blocks/copy.js';
  import { ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form: failure }: PageProps = $props();
  const form = $derived(failure ?? ('recovery' in data ? data.recovery : null));
  const t = $derived(ui(data.locale));
  const description = $derived(data.section.description ?? data.section.title);
  const followForm = $derived(
    data.follow?.blocks[0]?.type === 'form' ? data.follow.blocks[0].form : null
  );
</script>

<svelte:head>
  <title>{data.section.title}</title>
  <meta name="description" content={description} />
  <link rel="canonical" href={data.head.canonical} />
  {#each data.head.alternates as alternate (alternate.hreflang)}
    <link rel="alternate" hreflang={alternate.hreflang} href={alternate.href} />
  {/each}
  {#each data.head.feeds as feed (feed.href)}
    <link rel="alternate" type={feed.type} href={feed.href} title={feed.title} />
  {/each}
  <meta property="og:type" content="website" />
  <meta property="og:locale" content={data.head.share.locale} />
  {#each data.head.share.alternates as locale (locale)}
    <meta property="og:locale:alternate" content={locale} />
  {/each}
  <meta property="og:title" content={data.section.title} />
  <meta property="og:description" content={description} />
  <meta property="og:url" content={data.head.canonical} />
</svelte:head>

<main class="page section-page">
  {#if data.cover}
    <figure class="block image layout-wide page-hero">
      <Picture image={data.cover} base={data.base} sizes={IMAGE_SIZES.wide} framed eager />
      {#if data.cover.caption || data.cover.credit}
        <figcaption>
          {#if data.cover.caption}<span class="caption-text">{data.cover.caption}</span>{/if}
          {#if data.cover.credit}<Credit
              credit={data.cover.credit}
              words={blockCopy(data.locale).credit}
              base={data.base}
            />{/if}
        </figcaption>
      {/if}
    </figure>
  {/if}
  <h1>{data.section.title}</h1>
  {#if data.section.description}<p class="lead">{data.section.description}</p>{/if}
  {#if data.section.links.length}
    <nav class="actions section-subscribe" aria-label={t('public.sections.subscribe')}>
      {#each data.section.links as link, i (i)}
        <a class="button secondary" href={link.url}>
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            aria-hidden="true"
            focusable="false"
          >
            <path d="M7 17 17 7M7 7h10v10" />
          </svg>
          <span>{link.label ?? t(`public.sections.kind.${link.kind}`)}</span>
        </a>
      {/each}
    </nav>
  {/if}
  {#if data.follow}
    <section class="section-follow" aria-labelledby="follow-by-mail-title">
      <h2 id="follow-by-mail-title">{t('public.sections.follow')}</h2>
      {#if data.followed}
        <p role="status">{followForm?.thankYou || t('public.sections.followed')}</p>
      {:else}
        <Blocks model={data.follow} formState={form ?? null} />
      {/if}
    </section>
  {/if}
  {#if data.articles.length}
    <section class="layout-wide" aria-labelledby="latest-episodes">
      <h2 id="latest-episodes">{t('public.sections.latest')}</h2>
      <div class="archive-articles">
        {#each data.articles as article (article.id)}
          <div class="archive-article">
            <ArticleCard
              title={article.title}
              href={article.href}
              base={data.base}
              image={article.image}
              sizes="(min-width: 64rem) 22rem, (min-width: 38rem) 50vw, calc(100vw - 2rem)"
              placeholder={data.placeholder}
              heading="h3"
              date={article.date}
              summary={article.summary}
              restrictedLabel={article.restricted ? t('block.overview.restricted') : null}
              recording={article.recording}
            />
          </div>
        {/each}
      </div>
    </section>
  {:else}
    <p>{t('public.sections.empty')}</p>
  {/if}
  {#if data.previous || data.next}
    <nav class="archive-pagination" aria-label={t('public.sections.latest')}>
      {#if data.previous}<a href={data.previous} rel="prev">{t('public.people.previous')}</a>{/if}
      {#if data.next}<a href={data.next} rel="next">{t('public.people.next')}</a>{/if}
    </nav>
  {/if}
</main>
