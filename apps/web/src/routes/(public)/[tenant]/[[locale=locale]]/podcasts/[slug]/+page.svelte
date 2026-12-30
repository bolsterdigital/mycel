<!-- A podcast's page (ADR 046 rule 7): a modest square cover beside the title, who makes it, what it
     is and where to subscribe, then the episodes, then the news about it. The title stands first in
     the HTML and the cover beside it by the grid (theme/layout/podcast-page.css). Rejected: the cover across the
     page as a section has it, because a square cover with a title in it is not a photograph. -->
<script lang="ts">
  import Credit from '#lib/blocks/Credit.svelte';
  import Picture from '#lib/blocks/Picture.svelte';
  import { blockCopy } from '#lib/blocks/copy.js';
  import ArchiveCards from '#lib/public/archive/ArchiveCards.svelte';
  import ListHead from '#lib/public/archive/ListHead.svelte';
  import SubscribeLinks from '#lib/public/archive/SubscribeLinks.svelte';
  import { fill, ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const podcast = $derived(data.podcast);
  const position = ({
    season,
    number,
  }: {
    season?: number | undefined;
    number?: number | undefined;
  }) =>
    season && number
      ? fill(t('public.podcasts.seasonEpisode'), { season, number })
      : season
        ? fill(t('public.podcasts.season'), { season })
        : number
          ? fill(t('public.podcasts.episode'), { number })
          : undefined;
  const episodes = $derived(
    data.episodes.map((episode) => {
      const at = position(episode);
      return { ...episode, ...(at ? { position: at } : {}) };
    })
  );
</script>

<ListHead
  title={podcast.title}
  description={podcast.description ?? podcast.title}
  head={data.head}
  feeds={[{ type: 'application/rss+xml', href: data.feed, title: podcast.title }]}
/>

<main class="page section-page podcast-page" data-layout="frame">
  <header class="page-opening podcast-opening" class:with-cover={data.cover}>
    <h1>{podcast.title}</h1>
    {#if data.cover}
      <figure class="podcast-cover">
        <Picture
          image={data.cover}
          base={data.base}
          sizes="(min-width: 40rem) 16rem, 10rem"
          framed
          eager
        />
        {#if data.cover.credit}<figcaption>
            <Credit
              credit={data.cover.credit}
              words={blockCopy(data.locale).credit}
              base={data.base}
            />
          </figcaption>{/if}
      </figure>
    {/if}
    <div class="podcast-text">
      <p>{fill(t('public.podcasts.maker'), { name: data.maker })}</p>
      {#if podcast.description}<p class="lead">{podcast.description}</p>{/if}
      <SubscribeLinks
        links={podcast.links}
        feed={data.feed}
        support={podcast.support}
        locale={data.locale}
      />
    </div>
  </header>
  {#if episodes.length}
    <ArchiveCards
      id="episodes"
      title={t('public.podcasts.episodes')}
      cards={episodes}
      placeholder={data.placeholder}
      base={data.base}
      locale={data.locale}
    />
  {:else}
    <p>{t('public.podcasts.empty')}</p>
  {/if}
  {#if data.previous || data.next}
    <nav class="archive-pagination" aria-label={t('public.podcasts.episodes')}>
      {#if data.previous}<a href={data.previous} rel="prev">{t('public.people.previous')}</a>{/if}
      {#if data.next}<a href={data.next} rel="next">{t('public.people.next')}</a>{/if}
    </nav>
  {/if}
  {#if data.news.length}
    <ArchiveCards
      id="podcast-news"
      title={t('public.podcasts.news')}
      cards={data.news}
      placeholder={data.placeholder}
      base={data.base}
      locale={data.locale}
    />
  {/if}
</main>
