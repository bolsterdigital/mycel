<!-- An overview: the items the block's filter finds, read when the page is, as cards
     (image, title, date, summary) or as a list (title, date). An event's card shows when it takes
     place instead of when it was published, and where. A restricted item says it is for members,
     as text, in both layouts; its link leads to the teaser. The cards wear the campaign card's
     surface and image rules, so a site has two card styles, not three; a card without an image
     gets the site's placeholder in the same area (MY-277); overview.css lays out the
     grid and the list and gives a card its own title size and states (MY-266 PR E). Each title is
     the card's one link and names it, so the image is decorative; overview.css stretches it over
     the whole card. Rejected: the card as one link around everything, which reads the date and
     summary into the link's name.
     In a campaign index (MY-292) a card says its kind and, unless open, where participation
     stands, in place of the date, and shows the public count as the campaign card does; a
     hidden counter shows nothing. The list layout names a phase other than open after the title.
     An event keeps its moment in both: a sign-up for an evening says when the evening is.
     With an archive the block ends in plain page links (`?p=2`), no JavaScript. An empty overview
     renders nothing unless its visitor filters can still be changed. An archive of newsletter
     editions has a search field on top, and its list shows each edition's introduction. -->
<script lang="ts">
  import { headingTag } from './headings.js';
  import type { RenderBlock, RenderModel } from './model.js';
  import { withBase } from './rich-text.js';
  import ArticleCard from './ArticleCard.svelte';
  import CardPlaceholder from './CardPlaceholder.svelte';
  import Picture from './Picture.svelte';
  import OverviewFilters from './OverviewFilters.svelte';
  import OverviewSearch from './OverviewSearch.svelte';
  import CampaignCount from './CampaignCount.svelte';
  import { sizesOf } from './sizes.js';

  let {
    block,
    model,
    anchor,
    depth,
    eager = false,
  }: {
    block: Extract<RenderBlock, { type: 'overview' }>;
    model: RenderModel;
    anchor?: string;
    /** The heading depth the block sits under (1: under the document title); its own title is one deeper. */
    depth: number;
    eager?: boolean;
  } = $props();

  const copy = $derived(model.copy.overview);
  const campaignCopy = $derived(model.copy.campaign);
  const sizes = $derived(sizesOf(model.layout));
</script>

{#if block.entries.length || block.filters || block.search}
  <section id={anchor} class="block overview overview-{block.layout} width-{block.width}">
    {#if block.filters}<OverviewFilters filters={block.filters} base={model.base} />{/if}
    {#if block.search}<OverviewSearch
        search={block.search}
        base={model.base}
        id={anchor ?? block.id}
      />{/if}
    {#if block.entries.length}
      <ul class="overview-items">
        {#each block.entries as entry, i (entry.id)}
          <li class="overview-item">
            {#if block.layout === 'opening' && i > 0}
              <article class="overview-card recent-story">
                <div class="recent-story-text">
                  <svelte:element this={headingTag(depth + 1)} class="overview-card-title">
                    <a href={withBase(model.base, entry.href)}>{entry.title}</a>
                  </svelte:element>
                  <p class="overview-meta">
                    <time class="overview-date" datetime={entry.date.iso}>{entry.date.label}</time>
                    {#if entry.restricted}<span class="overview-access">{copy.restricted}</span
                      >{/if}
                  </p>
                </div>
                {#if entry.image}
                  <div class="campaign-card-image">
                    <Picture
                      image={entry.image}
                      base={model.base}
                      sizes={sizes.recentStory}
                      framed
                    />
                  </div>
                {:else if model.placeholder}
                  <CardPlaceholder placeholder={model.placeholder} />
                {/if}
              </article>
            {:else if block.layout !== 'list'}
              {#snippet metadata()}
                {#if entry.campaign}
                  {@const c = entry.campaign}
                  {#if entry.event}
                    <time class="overview-date" datetime={entry.date.iso}>{entry.date.label}</time>
                  {/if}
                  <span class="campaign-kind">
                    {campaignCopy.kind[c.kind]}{c.phase === 'open'
                      ? ''
                      : ` · ${campaignCopy.phase[c.phase]}`}
                  </span>
                {:else if entry.vacancy}
                  <span class="overview-vacancy">{entry.vacancy}</span>
                {/if}
              {/snippet}
              {#snippet count()}
                {#if entry.campaign}
                  <CampaignCount
                    campaign={entry.campaign}
                    {model}
                    id="{anchor ?? block.id}-{entry.id}"
                  />
                {/if}
              {/snippet}
              <ArticleCard
                title={entry.title}
                href={withBase(model.base, entry.href)}
                base={model.base}
                image={entry.image}
                sizes={(entry.leadStory ? sizes.leadStory : sizes.card)[block.width]}
                placeholder={entry.leadStory ? undefined : model.placeholder}
                leadStory={entry.leadStory && {
                  ...entry.leadStory,
                  creditWords: model.copy.credit,
                }}
                heading={headingTag(depth + 1)}
                date={entry.date}
                summary={entry.summary}
                section={entry.section}
                place={entry.place}
                restrictedLabel={entry.restricted ? copy.restricted : null}
                recording={entry.recording}
                eager={eager && i === 0}
                metadata={entry.campaign || entry.vacancy ? metadata : undefined}
                footer={entry.campaign ? count : undefined}
              />
            {:else}
              <a href={withBase(model.base, entry.href)}>{entry.title}</a>
              {#if entry.campaign}
                {#if entry.event}
                  <time class="overview-date" datetime={entry.date.iso}>{entry.date.label}</time>
                {/if}
                {#if entry.campaign.phase !== 'open'}<span class="overview-access"
                    >{campaignCopy.phase[entry.campaign.phase]}</span
                  >{/if}
              {:else if entry.vacancy}
                <span>{entry.vacancy}</span>
              {:else}
                <time class="overview-date" datetime={entry.date.iso}>{entry.date.label}</time>
              {/if}
              {#if entry.restricted}<span class="overview-access">{copy.restricted}</span>{/if}
              {#if block.introductions && entry.summary}<p class="overview-introduction">
                  {entry.summary}
                </p>{/if}
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if block.older || block.newer}
      <nav class="overview-pages" aria-label={copy.label}>
        {#if block.newer}<a href={withBase(model.base, block.newer)}>{copy.newer}</a>{/if}
        {#if block.older}<a href={withBase(model.base, block.older)}>{copy.older}</a>{/if}
      </nav>
    {/if}
  </section>
{/if}
