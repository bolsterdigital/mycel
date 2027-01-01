// What a `podcast` block shows: a podcast that is on, with its newest published episode in this
// locale. Read when the host page is, so a new episode, a withdrawn one and a podcast that is
// switched off all show at the next request. An episode for members is the newest one too: it is
// named as its teaser card, says so and has no sound here, whoever reads (ADR 016; the page is the
// same for everybody). Sound of its own plays by the grant of its article (ADR 046 rule 7); this
// says that there is one and how long it lasts, never where the file is.
//
// Rejected: a use case of its own, which would give MCP and HTTP a second way to read what
// `content.public_podcast.get` already answers, and that use case itself here, which also reads the
// news and the signup form; and the newest public episode while a newer one is for members, which
// would call an older one the newest.
import { pickAny } from '../../i18n/locale.js';
import type { ImagePlacement } from '../../media/placement.js';
import type { TransactionContext } from '../../ports.js';
import { cardEntry, type OverviewEntry } from '../published/overview.js';
import { cardRecordings } from '../published/recording.js';
import { episodePosition } from './link.js';
import { playableEpisodeAudio } from './play.js';
import '../ports.js';
import '../../theme/ports.js';

export interface FeaturedEpisode {
  card: OverviewEntry;
  season?: number;
  number?: number;
  /** The length of its sound or its video; null when unknown, hidden or for members. */
  seconds: number | null;
  /** Its own sound is granted to any visitor on its play action. */
  playable: boolean;
}

export interface FeaturedPodcast {
  slug: string;
  title: string;
  description: string | null;
  imageId: string | null;
  imagePlacement?: ImagePlacement | undefined;
  /** Null while nothing is published in this locale. */
  episode: FeaturedEpisode | null;
}

/** The podcast as a block shows it, or null while it is off or gone. */
export async function featuredPodcast(
  ctx: TransactionContext,
  podcastId: string,
  locale: string
): Promise<FeaturedPodcast | null> {
  const podcast = await ctx.podcasts.get(podcastId);
  if (!podcast?.enabled) return null;
  const [row] = await ctx.content.publishedCards(
    { locale, podcast: { id: podcast.id, kind: 'episode' }, order: 'newest', restricted: true },
    0,
    1
  );
  let episode: FeaturedEpisode | null = null;
  if (row) {
    const images = (await ctx.siteSettings.images()).value;
    const { timeZone } = (await ctx.siteSettings.general()).value;
    const recordings = await cardRecordings(ctx, [row.document]);
    const card = cardEntry(row, false, locale, images, timeZone, recordings);
    const own = card.restricted ? null : await playableEpisodeAudio(ctx, row.document);
    episode = {
      card,
      ...episodePosition(row.document),
      seconds: own?.seconds ?? card.recording?.seconds ?? null,
      playable: own !== null,
    };
  }
  return {
    slug: podcast.slug,
    title: pickAny(podcast.title, locale) ?? podcast.slug,
    description: podcast.description?.[locale] ?? null,
    imageId: podcast.imageId ?? null,
    imagePlacement: podcast.imagePlacement,
    episode,
  };
}
