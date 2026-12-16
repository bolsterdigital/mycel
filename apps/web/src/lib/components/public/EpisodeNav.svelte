<!-- The previous and next episode under a Video/audio article (MY-306): a navigation named
     "Episodes", the older episode at the start and the newer one at the end, each a title link
     with the card's play mark and length, then the link to all episodes of the section. A side
     without a neighbour stays empty; without either only the section link shows. No JavaScript.
     Rejected: arrows without words, which say nothing to a screen reader listing the links. -->
<script lang="ts">
  import { withBase } from '#lib/blocks/rich-text.js';
  import type { RenderEpisodes } from '#lib/server/public/related/episodes.js';

  let { episodes, base }: { episodes: RenderEpisodes; base: string } = $props();
  const sides = $derived([
    ['previous', episodes.previous],
    ['next', episodes.next],
  ] as const);
</script>

<nav class="block episode-nav" aria-label={episodes.label}>
  {#if episodes.previous || episodes.next}
    <ul class="episode-nav-items">
      {#each sides as [side, episode] (side)}
        {#if episode}
          <li class="episode-nav-{side}">
            <span class="episode-nav-kind">{episode.kind}</span>
            <a href={withBase(base, episode.href)}>{episode.title}</a>
            {#if episode.recording || episode.restricted}
              <span class="episode-nav-meta">
                {#if episode.recording}
                  <span class="overview-recording">
                    <svg
                      class="overview-play"
                      viewBox="0 0 16 16"
                      aria-hidden="true"
                      focusable="false"
                    >
                      <path d="M4 2.5v11l9-5.5z" />
                    </svg>
                    {episode.recording.label}{#if episode.recording.duration}{' · '}<time
                        datetime={episode.recording.duration.iso}
                        >{episode.recording.duration.label}</time
                      >{/if}
                  </span>
                {/if}
                {#if episode.restricted}<span class="overview-access">{episode.restricted}</span
                  >{/if}
              </span>
            {/if}
          </li>
        {/if}
      {/each}
    </ul>
  {/if}
  <p class="episode-nav-all">
    <a href={withBase(base, episodes.all.href)}>{episodes.all.label}</a>
  </p>
</nav>
