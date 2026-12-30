<!-- A titled grid of cards on a list page of the site: a section's articles, a podcast's episodes and
     its news. Rejected: the overview block, whose choices and pages an editor sets. -->
<script lang="ts">
  import ArticleCard from '#lib/blocks/ArticleCard.svelte';
  import { sizesOf } from '#lib/blocks/sizes.js';
  import type { CardPlaceholder } from '#lib/blocks/model.js';
  import type { ArchiveCard } from '#lib/server/public/archive/archive-cards.js';
  import { ui } from '../../../i18n/index.js';

  let {
    id,
    title,
    cards,
    placeholder,
    base,
    locale,
  }: {
    /** The heading's id, which names the region. */
    id: string;
    title: string;
    cards: readonly (ArchiveCard & { position?: string })[];
    placeholder: CardPlaceholder | undefined;
    base: string;
    locale: string;
  } = $props();
  const t = $derived(ui(locale));
  const sizes = sizesOf('frame');
</script>

<section class="width-wide" aria-labelledby={id}>
  <h2 {id}>{title}</h2>
  <div class="archive-articles">
    {#each cards as card (card.id)}
      <div class="archive-article">
        <ArticleCard
          title={card.title}
          href={card.href}
          {base}
          image={card.image}
          sizes={sizes.card.wide}
          {placeholder}
          heading="h3"
          date={card.date}
          place={card.position}
          summary={card.summary}
          restrictedLabel={card.restricted ? t('block.overview.restricted') : null}
          recording={card.recording}
        />
      </div>
    {/each}
  </div>
</section>
