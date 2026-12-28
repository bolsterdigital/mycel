<!-- A section is a public archive with ordinary links. Rejected: an embedded subscribe widget
     that adds third-party requests and needs JavaScript just to show a link. Following by mail
     (MY-318) is the section's own signup form below the links, a native form like any other;
     after a post the form's own thank-you takes its place. -->
<script lang="ts">
  import ArticleCard from '#lib/blocks/ArticleCard.svelte';
  import Blocks from '#lib/blocks/Blocks.svelte';
  import Opening from '#lib/blocks/Opening.svelte';
  import Picture from '#lib/blocks/Picture.svelte';
  import Credit from '#lib/blocks/Credit.svelte';
  import { sizesOf } from '#lib/blocks/sizes.js';
  import { blockCopy } from '#lib/blocks/copy.js';
  import { ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form: failure }: PageProps = $props();
  const form = $derived(failure ?? ('recovery' in data ? data.recovery : null));
  const t = $derived(ui(data.locale));
  const sizes = sizesOf('frame');
  const description = $derived(data.section.description ?? data.section.title);
  // The site's own podcast feed closes the row: a listener who uses one of the services finds it
  // first, and the feed is for every other podcast app.
  const subscriptions = $derived([
    ...data.section.links.map((link) => ({
      href: link.url,
      label: link.label ?? t(`public.sections.kind.${link.kind}`),
      icon: 'M7 17 17 7M7 7h10v10',
    })),
    ...(data.podcast
      ? [
          {
            href: data.podcast,
            label: t('public.sections.podcast'),
            icon: 'M4 4a16 16 0 0 1 16 16M4 11a9 9 0 0 1 9 9M5 19h.01',
          },
        ]
      : []),
  ]);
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

{#snippet introduction()}
  {#if data.section.description}<p class="lead">{data.section.description}</p>{/if}
  {#if subscriptions.length}
    <nav class="actions section-subscribe" aria-label={t('public.sections.subscribe')}>
      {#each subscriptions as link, i (i)}
        <a class="button secondary" href={link.href}>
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
            <path d={link.icon} />
          </svg>
          <span>{link.label}</span>
        </a>
      {/each}
    </nav>
  {/if}
{/snippet}

<main class="page section-page" data-layout="frame">
  {#if data.cover}
    <figure class="block image width-wide page-hero">
      <Picture image={data.cover} base={data.base} sizes={sizes.image.wide} framed eager />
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
  <Opening
    title={data.section.title}
    children={data.section.description || subscriptions.length ? introduction : undefined}
  />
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
    <section class="width-wide" aria-labelledby="latest-episodes">
      <h2 id="latest-episodes">{t('public.sections.latest')}</h2>
      <div class="archive-articles">
        {#each data.articles as article (article.id)}
          <div class="archive-article">
            <ArticleCard
              title={article.title}
              href={article.href}
              base={data.base}
              image={article.image}
              sizes={sizes.card.wide}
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
