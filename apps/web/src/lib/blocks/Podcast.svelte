<!-- One podcast on a page: its cover whole and square, its name and text, its newest episode with a
     play button, and two ways on: to the episode's page, which the whole panel leads to, and to all
     episodes. The button is a link to the episode's page, so it works without JavaScript; `/_site/episode-audio.js` makes it the play
     action of `EpisodeAudio` and puts the browser's own player in its place. The page carries that
     action and never an address of the file (ADR 046 rule 7). An episode for members has no button,
     because nobody hears it here; its page says so to a visitor. A podcast that is
     off renders nothing.
     The name is the block's heading and the kicker above it is no heading. Rejected: the form of
     the episode's page in the HTML (without JavaScript it leaves the page for a bare player, where
     a visitor who has not met the episode yet is better off on its page), and a way to follow in an app:
     there is one per service, and they stand as named buttons on both pages this block leads to. -->
<script lang="ts">
  import { fill, ui } from '../../i18n/index.js';
  import CardPlaceholder from './CardPlaceholder.svelte';
  import { headingTag } from './headings.js';
  import type { RenderBlock, RenderModel } from './model.js';
  import Picture from './Picture.svelte';
  import { withBase } from './rich-text.js';
  import { PODCAST_COVER_SIZES } from './sizes.js';

  let {
    block,
    model,
    anchor,
    depth,
    eager = false,
  }: {
    block: Extract<RenderBlock, { type: 'podcast' }>;
    model: RenderModel;
    anchor?: string | undefined;
    /** The heading depth the block sits under; the podcast's name is one deeper. */
    depth: number;
    eager?: boolean;
  } = $props();

  const t = $derived(ui(model.locale));
  const podcast = $derived(block.podcast);
  const episode = $derived(podcast?.episode ?? null);
  const href = (path: string) => withBase(model.base, path);
</script>

{#if podcast}
  <section id={anchor} class="block podcast width-{block.width}">
    <div
      class="podcast-panel"
      class:podcast-bare={!podcast.cover && !model.placeholder}
      class:podcast-quiet={!episode}
    >
      {#if podcast.cover}
        <div class="podcast-art">
          <Picture
            image={podcast.cover}
            base={model.base}
            sizes={PODCAST_COVER_SIZES}
            framed
            {eager}
          />
        </div>
      {:else if model.placeholder}
        <div class="podcast-art"><CardPlaceholder placeholder={model.placeholder} /></div>
      {/if}
      <div class="podcast-name">
        <p class="podcast-kicker">{t('block.podcast.kicker')}</p>
        <svelte:element this={headingTag(depth + 1)} class="podcast-title"
          ><a href={href(podcast.href)}>{podcast.title}</a></svelte:element
        >
      </div>
      {#if podcast.description}<p class="podcast-description">{podcast.description}</p>{/if}
      <div class="podcast-latest">
        {#if episode}
          <div class="podcast-episode">
            {#if !episode.restricted}
              <a
                class="button podcast-play"
                href={href(episode.href)}
                aria-label={fill(t('episode.play.title'), { title: episode.title })}
                data-episode-audio={episode.play ? href(episode.play) : undefined}
                data-title={episode.play ? episode.title : undefined}
                data-unavailable={episode.play ? t('episode.unavailable') : undefined}
              >
                <svg
                  viewBox="0 0 16 16"
                  width="24"
                  height="24"
                  aria-hidden="true"
                  focusable="false"
                >
                  <path d="M4 2.5v11l9-5.5z" fill="currentColor" />
                </svg>
              </a>
            {/if}
            <div class="podcast-episode-text">
              <p class="podcast-facts">
                <span>{t('block.podcast.latest')}</span>
                {#if episode.restricted}<span>{model.copy.overview.restricted}</span>{/if}
                {#if episode.position}<span>{episode.position}</span>{/if}
                <span><time datetime={episode.date.iso}>{episode.date.label}</time></span>
                {#if episode.duration}<span
                    ><time datetime={episode.duration.iso}>{episode.duration.label}</time></span
                  >{/if}
              </p>
              <p class="podcast-episode-title">{episode.title}</p>
            </div>
          </div>
        {/if}
        <p class="podcast-links">
          {#if episode}
            <a
              class="podcast-way"
              href={href(episode.href)}
              aria-label={fill(t('block.podcast.episode.title'), { title: episode.title })}
              >{t('block.podcast.episode')}<svg
                viewBox="0 0 24 24"
                width="20"
                height="20"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                aria-hidden="true"
                focusable="false"
              >
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg></a
            >
          {/if}
          <a class:podcast-way={!episode} href={href(podcast.href)}>{t('block.podcast.all')}</a>
        </p>
      </div>
    </div>
  </section>
{/if}
