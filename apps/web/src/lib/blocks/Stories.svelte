<!-- A newsletter's pieces (ADR 042 rule 2) on the web version: the overview's cards in the
     editor's order, so an edition reads like the rest of the site and the block needs no styles of
     its own. Each title is the card's one link and names it, so the image is decorative; a piece
     elsewhere has no date line, a piece of the site for members says so. An empty block renders
     nothing. Rejected: the cards block, whose cards have no image and a button instead of a
     linked title, and a stylesheet of its own, a third card style on one site. -->
<script lang="ts">
  import { headingTag } from './headings.js';
  import type { RenderBlock, RenderModel } from './model.js';
  import { withBase } from './rich-text.js';
  import ArticleCard from './ArticleCard.svelte';

  let {
    block,
    model,
    anchor,
    depth,
    eager = false,
  }: {
    block: Extract<RenderBlock, { type: 'stories' }>;
    model: RenderModel;
    anchor?: string;
    /** The heading depth the block sits under; each card's title is one deeper. */
    depth: number;
    eager?: boolean;
  } = $props();

  const sizes = $derived(
    block.width === 'content'
      ? '(min-width: 48rem) 20rem, 100vw'
      : '(min-width: 48rem) 24rem, 100vw'
  );
</script>

{#if block.entries.length}
  <section id={anchor} class="block overview overview-cards width-{block.width}">
    <ul class="overview-items">
      {#each block.entries as entry, i (i)}
        <li class="overview-item">
          <ArticleCard
            title={entry.title}
            href={withBase(model.base, entry.href)}
            base={model.base}
            image={entry.image}
            {sizes}
            placeholder={model.placeholder}
            heading={headingTag(depth + 1)}
            summary={entry.summary}
            restrictedLabel={entry.restricted ? model.copy.overview.restricted : null}
            eager={eager && i === 0}
          />
        </li>
      {/each}
    </ul>
  </section>
{/if}
