<!-- A titled grid of cards on a list page of the site: a section's articles, a podcast's episodes and
     its news, what a person wrote. Rejected: the overview block, whose choices and pages an editor
     sets. -->
<script lang="ts">
  import ArticleCard from '#lib/blocks/ArticleCard.svelte';
  import { sizesOf } from '#lib/blocks/sizes.js';
  import type { CardPlaceholder, RenderCardRecording, RenderImage } from '#lib/blocks/model.js';
  import { ui } from '../../../i18n/index.js';

  let {
    id,
    title,
    count,
    cards,
    placeholder,
    base,
    locale,
    eager = false,
  }: {
    /** The heading's id, which names the region. */
    id: string;
    title: string;
    /** How many there are on all pages together, beside the title. */
    count?: string;
    cards: readonly Card[];
    placeholder: CardPlaceholder | undefined;
    base: string;
    locale: string;
    /** The first card's image loads with priority: nothing above the cards is larger than it. */
    eager?: boolean;
  } = $props();
  interface Card {
    id: string;
    title: string;
    href: string;
    image: RenderImage | null;
    date: { iso: string; label: string } | undefined;
    summary: string | null;
    restricted: boolean;
    recording: RenderCardRecording | null;
    /** Where it stands in a series ("Aflevering 3"). */
    position?: string;
    /** Absent on a section's own page, whose title says it. */
    section?: string | undefined;
  }
  const t = $derived(ui(locale));
  const sizes = sizesOf('frame');
</script>

<section class="width-wide" aria-labelledby={id}>
  <h2 {id}>
    {title}{#if count}{' '}<span class="archive-count">{count}</span>{/if}
  </h2>
  <div class="archive-articles">
    {#each cards as card, i (card.id)}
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
          section={card.section}
          restrictedLabel={card.restricted ? t('block.overview.restricted') : null}
          recording={card.recording}
          eager={eager && i === 0}
        />
      </div>
    {/each}
  </div>
</section>
