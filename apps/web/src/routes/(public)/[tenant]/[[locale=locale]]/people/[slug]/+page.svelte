<!-- A person: who they are beside a small portrait, then what they wrote. Ordinary links and
     server-rendered content, usable without JavaScript. The page has the frame layout of a section's
     archive, so its cards are as wide as everywhere else. -->
<script lang="ts">
  import { PERSON_PAGE_SIZES, portraitSizes } from '#lib/blocks/sizes.js';
  import ArchiveCards from '#lib/public/archive/ArchiveCards.svelte';
  import Picture from '#lib/blocks/Picture.svelte';
  import StructuredData from '#lib/components/public/StructuredData.svelte';
  import { ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const role = $derived([data.person.role, data.person.organisation].filter(Boolean).join(', '));
  /** Where a reader follows this person, once there is something to follow. */
  const feed = $derived(data.articles.length ? data.personFeeds[0] : undefined);
</script>

<svelte:head>
  <title>{data.head.title}</title>
  <meta name="description" content={data.head.description} />
  <link rel="canonical" href={data.head.canonical} />
  {#each data.head.alternates as alternate (alternate.hreflang)}
    <link rel="alternate" hreflang={alternate.hreflang} href={alternate.href} />
  {/each}
  {#each data.personFeeds as feed (feed.href)}
    <link rel="alternate" type={feed.type} href={feed.href} title={feed.title} />
  {/each}
  <meta property="og:type" content="profile" />
  <meta property="og:locale" content={data.head.share.locale} />
  {#each data.head.share.alternates as locale (locale)}<meta
      property="og:locale:alternate"
      content={locale}
    />{/each}
  <meta property="og:title" content={data.head.title} />
  <meta property="og:description" content={data.head.description} />
  <meta property="og:url" content={data.head.canonical} />
</svelte:head>
<StructuredData value={data.head.structured} />
<main class="page section-page person-page" data-layout="frame">
  <header class="person-header width-wide">
    {#if data.portrait}<div class="person-photo person-portrait">
        <Picture
          image={data.portrait}
          base={data.base}
          sizes={portraitSizes(PERSON_PAGE_SIZES, data.portrait)}
          framed
          eager
        />
      </div>{/if}
    <div class="person-text">
      {#if role}<p class="person-role">{role}</p>{/if}
      <h1>{data.person.name}</h1>
      {#if data.person.bio}<p class="person-bio">{data.person.bio}</p>{/if}
      {#if data.person.publicEmail || data.person.phone || data.person.links.length || feed}
        <div class="person-contact">
          {#if data.person.publicEmail}<a href={`mailto:${data.person.publicEmail}`} rel="me"
              >{data.person.publicEmail}</a
            >{/if}
          {#if data.person.phone}<a href={`tel:${data.person.phone}`} rel="me"
              >{data.person.phone}</a
            >{/if}
          {#each data.person.links as link, i (i)}<a href={link.url} rel="me">{link.label}</a
            >{/each}
          {#if feed}<a href={feed.href}>{t('public.people.feed')}</a>{/if}
        </div>
      {/if}
    </div>
  </header>
  {#if data.articles.length}
    <hr class="page-rule" />
    <ArchiveCards
      id="person-articles"
      title={t('public.people.articles')}
      count={data.total}
      cards={data.articles}
      placeholder={data.placeholder}
      base={data.base}
      locale={data.locale}
      eager
    />
  {/if}
  {#if data.previous || data.next}<nav
      class="archive-pagination"
      aria-label={t('public.people.articles')}
    >
      {#if data.previous}<a href={data.previous} rel="prev">{t('public.people.previous')}</a>{/if}
      {#if data.next}<a href={data.next} rel="next">{t('public.people.next')}</a>{/if}
    </nav>{/if}
</main>
