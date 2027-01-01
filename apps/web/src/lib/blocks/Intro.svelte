<!-- An item's one document header (ADR 025, brief #105): the title (the page's only h1), lead, an
     event's when and where, hero image and an article's meta line, the same markup on the public page and in both previews, so
     a preview shows what the page will. The hero is the page's first image: it loads eagerly and
     with priority. The cover is an article's option: the title in marked lines on the validated
     primary pair, never bare text on a photo, and an arrow that is a link, so it works without a
     script. The split header is a page's option (ADR 025, amended 2026-11-23): title, lead, an
     event's when and where and at most one button in a panel on the accent pair, the image beside
     it, stacked under the panel in a narrow container. Rejected: a CSS background image, which
     loses alt, srcset and the LCP hint. A media article's recording (ADR 025, amended 2026-11-27)
     takes the image's place: title, lead, the player with its transcript, then the meta line with
     the duration; the video's poster is the header's image. A front page in the frame layout
     (amended 2026-12-24) keeps its h1 for screen readers and search and does not show it: the logo
     above it says the same. Every other page in that layout opens with its lead beside the title
     (`Opening`, amended 2026-12-25). An episode (ADR 046 rule 5) is drawn by its kind: the
     podcast's name and cover as a link to its page, the title, the player (the recording on top,
     its own MP3, or both), where to subscribe, then the meta line; the body is its show notes. -->
<script lang="ts">
  import { withBase } from './rich-text.js';
  import Actions from './Actions.svelte';
  import Credit from './Credit.svelte';
  import EpisodeAudio from './EpisodeAudio.svelte';
  import MediaStage from './MediaStage.svelte';
  import Opening from './Opening.svelte';
  import Picture from './Picture.svelte';
  import SubscribeLinks from '../public/archive/SubscribeLinks.svelte';
  import { sizesOf } from './sizes.js';
  import type { RenderIntro, RenderMeta, RenderModel } from './model.js';

  let { intro, model }: { intro: RenderIntro; model: RenderModel } = $props();
  const { wide } = $derived(sizesOf(model.layout).image);
  const introduced = $derived(!!(intro.lead || intro.event || intro.vacancy));
</script>

{#snippet caption()}
  {#if intro.hero?.caption}<span class="caption-text">{intro.hero.caption}</span>{/if}
  {#if intro.hero?.credit}<Credit
      credit={intro.hero.credit}
      words={model.copy.credit}
      base={model.base}
    />{/if}
{/snippet}

{#snippet lead()}
  {#if intro.lead}<p class="lead">{intro.lead}</p>{/if}
{/snippet}

{#snippet event()}
  {#if intro.vacancy}
    <dl class="page-event">
      {#each intro.vacancy.facts as fact (fact.term)}<div>
          <dt>{fact.term}</dt>
          <dd>{fact.value}</dd>
        </div>{/each}
    </dl>
    {#if intro.vacancy.action}
      <div class="intro-action align-center">
        <Actions actions={[intro.vacancy.action]} base={model.base} />
      </div>
    {/if}
  {/if}
  {#if intro.event}
    <dl class="page-event">
      <div>
        <dt>{intro.event.when.term}</dt>
        <dd><time datetime={intro.event.when.iso}>{intro.event.when.label}</time></dd>
      </div>
      {#if intro.event.where}
        <div>
          <dt>{intro.event.where.term}</dt>
          <dd>{intro.event.where.text}</dd>
        </div>
      {/if}
      {#if intro.event.online}
        <div>
          <dt>{intro.event.online.term}</dt>
          <dd><a href={intro.event.online.href}>{intro.event.online.text}</a></dd>
        </div>
      {/if}
      {#if intro.event.registration?.text}
        <div>
          <dt>{intro.event.registration.term}</dt>
          <dd>{intro.event.registration.text}</dd>
        </div>
      {/if}
    </dl>
    {#if intro.event.registration?.action}
      <div class="intro-action align-center">
        <Actions actions={[intro.event.registration.action]} base={model.base} />
      </div>
    {/if}
  {/if}
{/snippet}

{#snippet introduction()}
  {@render lead()}
  {@render event()}
{/snippet}

<!-- Every section the article stands in, in the editor's order. Each name holds together and the
     dot stays with the name before it, so a narrow line breaks between two sections. -->
{#snippet sectionNames(sections: RenderMeta['sections'])}
  {#each sections as { name, href }, index (index)}{#if index}{' '}{/if}<span class="section-name"
      >{#if href}<a class="section-link" {href}>{name}</a
        >{:else}{name}{/if}{#if index < sections.length - 1}{' ·'}{/if}</span
    >{/each}
{/snippet}

{#snippet meta()}
  {#if intro.article}
    <div class="page-meta article-meta" class:expanded={intro.article.portraits}>
      {#if intro.article.authors.length}
        <div class="article-authors">
          {#each intro.article.authors as author, index (index)}
            <span class="article-author">
              {#if author.image}<Picture
                  image={author.image}
                  base={model.base}
                  sizes="3rem"
                  framed
                />{/if}
              {#if author.href}<a href={withBase(model.base, author.href)}>{author.name}</a
                >{:else}<span>{author.name}</span>{/if}
            </span>
          {/each}
        </div>
      {/if}
      {#if intro.meta?.date}<time datetime={intro.meta.date.iso}>{intro.meta.date.label}</time>{/if}
      {#if intro.article.readingTime}<span>{intro.article.readingTime}</span>{/if}
      {#if intro.header !== 'wide' && intro.meta?.sections.length}<span
          >{@render sectionNames(intro.meta.sections)}</span
        >{/if}
    </div>
  {:else if intro.meta}
    <p class="page-meta">
      {#if intro.meta.date}<time datetime={intro.meta.date.iso}>{intro.meta.date.label}</time
        >{/if}{#if intro.meta.byline}{#if intro.meta.date}{' · '}{/if}{intro.meta.byline &&
        !intro.meta.bylineParts
          ? intro.meta.byline
          : ''}{#if intro.meta.bylineParts}{#each intro.meta.bylineParts as part, i (i)}{#if part.href}<a
                href={part.href}>{part.text}</a
              >{:else}{part.text}{/if}{/each}{/if}{/if}{#if intro.meta.sections.length}{#if intro.meta.date || intro.meta.byline}{' · '}{/if}{@render sectionNames(
          intro.meta.sections
        )}{/if}
    </p>
  {/if}
{/snippet}

{#if intro.recording || intro.episode || intro.audio}
  {#if intro.episode}
    <p class="episode-show">
      <a href={withBase(model.base, intro.episode.href)}>
        {#if intro.episode.cover}<Picture
            image={intro.episode.cover}
            base={model.base}
            sizes="3rem"
            framed
            eager
          />{/if}
        <span>{intro.episode.title}</span>
      </a>
      {#if intro.episode.position}<span class="episode-position">{intro.episode.position}</span
        >{/if}
    </p>
  {/if}
  <h1>{model.title}</h1>
  {@render lead()}
  {#if intro.recording}<MediaStage recording={intro.recording} {model} />{/if}
  {#if intro.audio}<EpisodeAudio audio={intro.audio} {model} beside={!!intro.recording} />{/if}
  {#if intro.episode}
    <div class="episode-subscribe width-normal">
      <SubscribeLinks
        links={intro.episode.links}
        feed={intro.episode.feed}
        support={intro.episode.support}
        locale={model.locale}
      />
      {#if intro.episode.personal}
        <p>
          <a href={intro.episode.personal.href} rel="nofollow">{intro.episode.personal.label}</a>
        </p>
      {/if}
    </div>
  {/if}
  {@render meta()}
{:else if intro.header === 'wide'}
  <header class="wide-article-heading">
    {#if intro.meta?.sections.length}
      <p class="wide-article-section">
        {@render sectionNames(intro.meta.sections)}
      </p>
    {/if}
    <h1>{model.title}</h1>
    {#if intro.article?.series}<p class="wide-article-series">{intro.article.series}</p>{/if}
    {@render lead()}
  </header>
  {#if intro.hero}
    {@const portrait = intro.hero.height > intro.hero.width}
    <figure class="block image width-wide wide-article-image" class:portrait>
      <Picture
        image={intro.hero}
        base={model.base}
        sizes={portrait ? 'min(40dvh, 100vw)' : wide}
        eager
      />
      {#if intro.hero.caption || intro.hero.credit}
        <figcaption>{@render caption()}</figcaption>
      {/if}
    </figure>
  {/if}
  {@render meta()}
  {#if !intro.hero}<hr class="page-rule" />{/if}
{:else if intro.header === 'cover' && intro.hero}
  <header class="page-cover">
    <Picture image={intro.hero} base={model.base} sizes="100vw" framed eager />
    <h1><span>{model.title}</span></h1>
    <a class="page-cover-arrow" href="#page-content" aria-label={model.copy.toContent}>
      <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
        <path
          d="M12 5v14M6 13l6 6 6-6"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </a>
  </header>
  {#if intro.hero.caption || intro.hero.credit}
    <p class="page-cover-caption">{@render caption()}</p>
  {/if}
  <div id="page-content"></div>
  {@render lead()}
  {@render event()}
  {@render meta()}
{:else if intro.header === 'split' && intro.hero}
  <header class="page-split">
    <div class="page-split-panel">
      <h1>{model.title}</h1>
      {@render lead()}
      {@render event()}
      <Actions actions={intro.action ? [intro.action] : []} base={model.base} />
    </div>
    <div class="page-split-media">
      <Picture
        image={intro.hero}
        base={model.base}
        sizes="(min-width: 56rem) 50vw, 100vw"
        framed
        eager
      />
    </div>
  </header>
  {#if intro.hero.caption || intro.hero.credit}
    <p class="page-cover-caption">{@render caption()}</p>
  {/if}
  {@render meta()}
{:else}
  {#if model.layout === 'frame' && !intro.titleHidden}
    <Opening title={model.title} children={introduced ? introduction : undefined} />
  {:else}
    <h1 class:title-hidden={intro.titleHidden}>{model.title}</h1>
    {@render introduction()}
  {/if}
  {#if intro.hero}
    <figure class="block image width-wide page-hero" class:article-compact={!!intro.article}>
      <Picture
        image={intro.hero}
        base={model.base}
        sizes={intro.article ? '(max-width: 40rem) 100vw, min(67.5dvh, 45rem)' : wide}
        framed={!!intro.article}
        eager
      />
      {#if intro.hero.caption || intro.hero.credit}
        <figcaption>{@render caption()}</figcaption>
      {/if}
    </figure>
  {/if}
  {@render meta()}
  {#if !intro.hero && !intro.titleHidden}<hr class="page-rule" />{/if}
{/if}

<style>
  .intro-action {
    margin-block-end: var(--space-3);
  }
</style>
