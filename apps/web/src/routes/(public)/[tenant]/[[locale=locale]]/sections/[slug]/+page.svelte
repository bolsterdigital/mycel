<!-- A section is a public archive with ordinary links. Following by mail
     (MY-318) is the section's own signup form below the links, a native form like any other;
     after a post the form's own thank-you takes its place. -->
<script lang="ts">
  import Blocks from '#lib/blocks/Blocks.svelte';
  import Opening from '#lib/blocks/Opening.svelte';
  import Picture from '#lib/blocks/Picture.svelte';
  import Credit from '#lib/blocks/Credit.svelte';
  import ArchiveCards from '#lib/public/archive/ArchiveCards.svelte';
  import ListHead from '#lib/public/archive/ListHead.svelte';
  import SubscribeLinks from '#lib/public/archive/SubscribeLinks.svelte';
  import { sizesOf } from '#lib/blocks/sizes.js';
  import { blockCopy } from '#lib/blocks/copy.js';
  import { ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form: failure }: PageProps = $props();
  const form = $derived(failure ?? ('recovery' in data ? data.recovery : null));
  const t = $derived(ui(data.locale));
  const sizes = sizesOf('frame');
  const description = $derived(data.section.description ?? data.section.title);
  const followForm = $derived(
    data.follow?.blocks[0]?.type === 'form' ? data.follow.blocks[0].form : null
  );
</script>

<ListHead title={data.section.title} {description} head={data.head} feeds={data.head.feeds} />

{#snippet introduction()}
  {#if data.section.description}<p class="lead">{data.section.description}</p>{/if}
  <SubscribeLinks links={data.section.links} locale={data.locale} />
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
    children={data.section.description || data.section.links.length ? introduction : undefined}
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
    <ArchiveCards
      id="latest-episodes"
      title={t('public.sections.latest')}
      cards={data.articles}
      placeholder={data.placeholder}
      base={data.base}
      locale={data.locale}
    />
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
