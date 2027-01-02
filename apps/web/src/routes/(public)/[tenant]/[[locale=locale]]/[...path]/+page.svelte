<!-- A public page or article, or its thank-you page: the document header (`Intro`: title, the
     only h1 per ADR 004 rule 3, lead and hero image, in the order of the edit screen), then the
     blocks from the resolved model (lib/blocks), an article's corrections, the dossier boxes (MY-260) and "Read more" (MY-304); a failed form post comes back as `form`. A
     restricted item whose body was left out ends with the reader gate where the body would be. An
     article on a site with a drop cap carries `data-drop-cap`, which base.css reads (no style
     attribute under the CSP). The head carries the canonical URL, one alternate per published locale and
     the Open Graph tags with the share image (#66). -->
<script lang="ts">
  import { ui } from '../../../../../i18n/index.js';
  import Blocks from '#lib/blocks/Blocks.svelte';
  import Corrections from '#lib/components/public/Corrections.svelte';
  import StructuredData from '#lib/components/public/StructuredData.svelte';
  import CampaignLayout from '#lib/blocks/CampaignLayout.svelte';
  import Intro from '#lib/blocks/Intro.svelte';
  import Moment from '#lib/components/public/Moment.svelte';
  import Prefooter from '#lib/components/public/Prefooter.svelte';
  import DossierBox from '#lib/components/public/DossierBox.svelte';
  import ReadMore from '#lib/components/public/ReadMore.svelte';
  import EpisodeNav from '#lib/components/public/EpisodeNav.svelte';
  import PaywallMessage from '#lib/components/public/PaywallMessage.svelte';
  import ReaderGate from '#lib/components/public/ReaderGate.svelte';
  import ConsentBanner from '#lib/components/public/ConsentBanner.svelte';
  import { placeEmbeds } from '#lib/blocks/embeds.js';
  import type { PageProps } from './$types';

  let { data, form: failure }: PageProps = $props();
  const form = $derived(failure ?? ('recovery' in data ? data.recovery : null));
  // Server-rendered only (`csr = false`), so the page's one value is read once.
  // svelte-ignore state_referenced_locally
  placeEmbeds(data.view === 'item' ? data.embeds : []);

  const hasProblem = $derived(!!form && (form.errors.length > 0 || !!form.message));
  // A refused post whose form the page no longer shows (ADR 033 rule 3: a campaign closed while
  // the visitor was filling it in, on its landing page or in a card): the form would have printed
  // the refusal, so the page does, above the blocks.
  const orphanMessage = $derived(
    form?.message &&
      data.view === 'item' &&
      data.model.campaign?.form?.formId !== form.formId &&
      ![...data.model.blocks, ...(data.prefooter?.model.blocks ?? [])].some(
        (b) => (b.type === 'form' || b.type === 'campaign-card') && b.form?.formId === form.formId
      )
      ? form.message
      : null
  );
  // A `podcast` block that plays its newest episode here, in the page or in the zone under it.
  const playsEpisode = $derived(
    data.view === 'item' &&
      [...data.model.blocks, ...(data.prefooter?.model.blocks ?? [])].some(
        (b) => b.type === 'podcast' && b.podcast?.episode?.play
      )
  );
</script>

<svelte:head>
  {#if data.view === 'item' && data.dropCap && data.intro.article?.initial}<script
      type="module"
      src="/_site/article-initial.js"
    ></script>{/if}
  {#if data.view === 'thanks' || data.view === 'campaign-thanks'}
    <title>{data.title}</title>
  {:else}
    <title>{hasProblem ? `${data.errorPrefix} ` : ''}{data.head.title}</title>
    {#if data.head.description}<meta name="description" content={data.head.description} />{/if}
    {#if data.head.noindex}<meta name="robots" content="noindex" />{/if}
    <link rel="canonical" href={data.head.canonical} />
    {#each data.head.alternates as alt (alt.hreflang)}
      <link rel="alternate" hreflang={alt.hreflang} href={alt.href} />
    {/each}
    <meta property="og:type" content={data.head.share.type} />
    <meta property="og:title" content={data.head.title} />
    <meta property="og:locale" content={data.head.share.locale} />
    {#each data.head.share.alternateLocales as alternate (alternate)}
      <meta property="og:locale:alternate" content={alternate} />
    {/each}
    {#if data.view === 'item'}
      {#each data.archiveFeeds as feed (feed.href)}
        <link rel="alternate" type={feed.type} href={feed.href} title={feed.title} />
      {/each}
    {/if}
    <meta property="og:url" content={data.head.canonical} />
    {#if data.head.description}<meta
        property="og:description"
        content={data.head.description}
      />{/if}
    {#if data.head.image}
      <meta property="og:image" content={data.head.image.src} />
      <meta property="og:image:type" content={data.head.image.type} />
      <meta property="og:image:width" content={String(data.head.image.width)} />
      <meta property="og:image:height" content={String(data.head.image.height)} />
      {#if data.head.image.alt}<meta property="og:image:alt" content={data.head.image.alt} />{/if}
      <!-- X takes a player only with an image beside it. -->
      <meta name="twitter:card" content={data.head.player ? 'player' : 'summary_large_image'} />
      {#if data.head.player}
        <meta name="twitter:player" content={data.head.player.src} />
        <meta name="twitter:player:width" content={String(data.head.player.width)} />
        <meta name="twitter:player:height" content={String(data.head.player.height)} />
      {/if}
    {:else}
      <meta name="twitter:card" content="summary" />
    {/if}
    {#if data.head.audio}
      <meta property="og:audio" content={data.head.audio.src} />
      <meta property="og:audio:type" content={data.head.audio.type} />
    {/if}
    {#if data.head.player}
      <meta property="og:video" content={data.head.player.src} />
      {#if data.head.player.src.startsWith('https:')}<meta
          property="og:video:secure_url"
          content={data.head.player.src}
        />{/if}
      <meta property="og:video:type" content={data.head.player.type} />
      <meta property="og:video:width" content={String(data.head.player.width)} />
      <meta property="og:video:height" content={String(data.head.player.height)} />
    {/if}
    {#if data.pageview}<script
        defer
        src="/_site/pageview.js"
        data-endpoint={data.pageview.endpoint}
        data-domain={data.pageview.domain}
        data-url={data.pageview.url}
        data-arrival={data.pageview.arrival}
      ></script>{/if}
    {#if data.embeds.length > 0}<script defer src="/_site/embed.js"></script>{/if}
    {#if data.model.blocks.some((block) => block.type === 'video' && block.play)}<script
        type="module"
        src="/_site/managed-video.js"
      ></script>{/if}
    {#if (data.view === 'item' && data.intro.audio) || playsEpisode}<script
        type="module"
        src="/_site/episode-audio.js"
      ></script>{/if}
    <!-- After managed-video.js: the read-along follows the player that script puts in the page. -->
    {#if data.view === 'item' && data.intro.recording?.play}<script
        type="module"
        src="/_site/read-along.js"
      ></script>{/if}
    {#if data.view === 'item' && data.intro.recording?.play && data.intro.recording.listen}<script
        type="module"
        src="/_site/watch-or-listen.js"
      ></script>{/if}
    {#if data.consent}
      <link rel="stylesheet" href="/_site/consent.css" />
      <script
        defer
        src="/_site/consent.js"
        data-container={data.consent.container}
        data-category={data.consent.category}
        data-scripts={data.consent.scripts.join(' ')}
        data-path={data.consent.cookiePath}
      ></script>
    {/if}
  {/if}
</svelte:head>

{#if data.view === 'item' && data.structured}<StructuredData value={data.structured} />{/if}

{#if data.view === 'campaign-thanks'}
  <!-- A campaign's thank-you view (ADR 038 rule 8): its landing page's layout, the form's thanks
       as lead, the count, then share links to the landing page and the way back. -->
  <main class="page">
    <CampaignLayout
      campaign={data.model.campaign!}
      intro={{ ...data.intro, lead: data.message || null }}
      model={data.model}
      actionHeading={false}
    >
      <section class="campaign-share" aria-labelledby="campaign-share">
        <h2 id="campaign-share">{data.share.title}</h2>
        <ul>
          {#each data.share.links as link (link.href)}
            <li><a class="button secondary" href={link.href}>{link.label}</a></li>
          {/each}
        </ul>
        <p>{data.share.addressLabel}: <a href={data.share.address}>{data.share.address}</a></p>
      </section>
      <p><a href={data.back.href}>{data.back.label}</a></p>
    </CampaignLayout>
  </main>
{:else if data.view === 'thanks'}
  <Moment title={data.title} lines={[data.message]} links={[data.back]} />
{:else}
  {#if data.consent}<ConsentBanner consent={data.consent} />{/if}
  <main
    class="page"
    data-layout={data.model.layout}
    data-reading-support={data.readingSupport ? '' : undefined}
    data-drop-cap={data.dropCap && !data.intro.article ? '' : undefined}
    data-measure-initial={data.dropCap && data.intro.article?.initial ? '' : undefined}
  >
    {#snippet refused()}
      {#if orphanMessage}
        <div class="block error-summary" role="alert" aria-labelledby="summary-refused">
          <h2 id="summary-refused">{data.model.copy.summaryTitle}</h2>
          <p>{orphanMessage}</p>
        </div>
      {/if}
    {/snippet}
    {#if data.model.campaign}
      <!-- A campaign's landing page (ADR 038 rule 2): the binding chooses the layout. -->
      {@render refused()}
      <CampaignLayout
        campaign={data.model.campaign}
        intro={data.intro}
        model={data.model}
        state={form ?? null}
      >
        <Blocks model={data.model} formState={form ?? null} eagerFirstImage={!data.intro.hero} />
      </CampaignLayout>
    {:else}
      <Intro intro={data.intro} model={data.model} />
      {#if data.edition}
        <div class="block width-normal edition-date">
          <time datetime={data.edition.date}>{data.edition.dateLabel}</time>
          {#if data.edition.archive}<a href={data.edition.archive}
              >{ui(data.locale)('public.edition.all')}</a
            >{/if}
          <!-- The form itself stands in or under the text; from here it is one press away. -->
          {#if data.edition.signup}<a class="button" href="#{data.edition.signup}"
              >{ui(data.locale)('public.edition.subscribe')}</a
            >{/if}
        </div>
      {/if}
      {@render refused()}
      <Blocks
        model={data.model}
        formState={form ?? null}
        eagerFirstImage={!data.intro.hero && !data.intro.recording?.poster}
        readingSupport={data.readingSupport}
      />
    {/if}
    {#if data.corrections}<Corrections corrections={data.corrections} />{/if}
    {#if data.gate}<ReaderGate gate={data.gate} />{/if}
    {#if data.message}<PaywallMessage message={data.message} />{/if}
    {#if data.edition && (data.edition.previous || data.edition.next)}
      <nav
        class="block width-normal edition-neighbours"
        aria-label={ui(data.locale)('public.edition.navigation')}
      >
        {#if data.edition.previous}
          <a href={data.edition.previous.href}
            ><span>← {ui(data.locale)('public.edition.previous')}</span><strong
              >{data.edition.previous.title}</strong
            ></a
          >
        {/if}
        {#if data.edition.next}
          <a href={data.edition.next.href}
            ><span>{ui(data.locale)('public.edition.next')} →</span><strong
              >{data.edition.next.title}</strong
            ></a
          >
        {/if}
      </nav>
    {/if}
    {#if data.episodes}<EpisodeNav episodes={data.episodes} base={data.model.base} />{/if}
    {#if data.dossiers}<DossierBox dossiers={data.dossiers} base={data.model.base} />{/if}
    {#if data.employer}
      <section class="block width-normal vacancy-employer" aria-labelledby="employer-heading">
        <h2 id="employer-heading">{ui(data.locale)('vacancy.about')} {data.employer.name}</h2>
        {#if data.employer.logo}<img src={data.employer.logo} alt="" width="128" height="96" />{/if}
        {#if data.employer.bio}<p>{data.employer.bio}</p>{/if}
        {#if data.employer.website}<a href={data.employer.website}
            >{ui(data.locale)('vacancy.website')} {data.employer.name}</a
          >{/if}
        {#if data.employer.related.length}<h3>{ui(data.locale)('vacancy.related')}</h3>
          <ul>
            {#each data.employer.related as row}<li><a href={row.href}>{row.title}</a></li>{/each}
          </ul>
        {/if}
      </section>
    {/if}
    {#if data.readMore}<ReadMore
        more={data.readMore}
        base={data.model.base}
        placeholder={data.model.placeholder}
      />{/if}
  </main>
  {#if data.prefooter}<Prefooter zone={data.prefooter} formState={form ?? null} />{/if}
{/if}

<style>
  .edition-date,
  .edition-neighbours {
    display: flex;
    flex-wrap: wrap;
    gap: 1rem;
    align-items: center;
  }
  .edition-date a:not(.button) {
    text-decoration: underline;
    display: inline-flex;
    align-items: center;
    min-block-size: 44px;
  }
  /* At 320 px and 200% text the label takes two lines, each of whole words. */
  .edition-date .button {
    hyphens: none;
  }
  .edition-neighbours a {
    flex: 1 1 14rem;
    min-inline-size: 0;
    min-block-size: 44px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: 1rem;
    border: 1px solid currentColor;
    text-decoration: none;
    overflow-wrap: break-word;
  }
  .edition-neighbours a:focus-visible {
    outline: 2px solid currentColor;
    outline-offset: 3px;
  }
  .edition-neighbours span {
    font-size: 0.875em;
  }
  .vacancy-employer img {
    object-fit: contain;
    max-width: 100%;
  }
  .vacancy-employer {
    overflow-wrap: break-word;
  }
</style>
