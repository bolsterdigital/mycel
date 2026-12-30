<!-- Every podcast of the site that is on, as cards with the square cover. Rejected: the latest
     episodes of all podcasts here, which is what an overview block on a page can show. -->
<script lang="ts">
  import ArticleCard from '#lib/blocks/ArticleCard.svelte';
  import { sizesOf } from '#lib/blocks/sizes.js';
  import ListHead from '#lib/public/archive/ListHead.svelte';
  import { ui } from '../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const sizes = sizesOf('frame');
</script>

<ListHead
  title={t('public.podcasts.title')}
  description={data.podcasts.map((podcast) => podcast.title).join(', ')}
  head={data.head}
/>

<main class="page section-page podcast-page" data-layout="frame">
  <header class="page-opening"><h1>{t('public.podcasts.title')}</h1></header>
  <div class="archive-articles podcast-shows">
    {#each data.podcasts as podcast (podcast.slug)}
      <div class="archive-article">
        <ArticleCard
          title={podcast.title}
          href={podcast.href}
          base={data.base}
          image={podcast.image}
          sizes={sizes.card.wide}
          placeholder={data.placeholder}
          heading="h2"
          summary={podcast.description}
        />
      </div>
    {/each}
  </div>
</main>
