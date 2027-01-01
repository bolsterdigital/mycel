// What an episode's page shows of its podcast and of its own MP3 (ADR 046 rules 5 and 7), from the
// published item: the show above the title and where to subscribe under the player, and the play
// action for a file the episode names. The two do not depend on each other: a podcast that is off
// leaves the article online and playable, without the show around it.
//
// An episode is drawn by its kind, not by a header the editor chose, so it has no hero image: the
// player stands where the image would, above the fold. The image still serves cards and sharing.
import type { PublishedItem } from '@mycel/core';
import type { RenderImage, RenderIntro } from '../../../blocks/model.js';
import { durationMinutes, isoDuration } from '../../../blocks/recording.js';
import { episodePosition } from '../../../public/episode-position.js';
import { episodePlayPath, podcastFeedPath, podcastPath } from '../../../public/podcast-path.js';
import { ui } from '../../../../i18n/index.js';

type Episode = Extract<NonNullable<PublishedItem['podcast']>, { kind: 'episode' }>;

export interface EpisodeIntroDeps {
  locale: string;
  defaultLocale: string;
  /** A path under the site, with its base: for a link the renderer does not base itself. */
  sitePath: (path: string) => string;
  /** Where a reader makes a podcast address of their own (ADR 048), from the site's root. */
  personalPath: string;
  /** The podcast's cover as a picture, or null without one. */
  cover: (podcast: Episode) => Promise<RenderImage | null>;
}

export async function withEpisode(
  intro: RenderIntro,
  item: Pick<PublishedItem, 'id' | 'title' | 'podcast' | 'episodeAudio' | 'gate' | 'access'>,
  deps: EpisodeIntroDeps
): Promise<RenderIntro> {
  const { locale, defaultLocale, sitePath } = deps;
  const show = item.podcast?.kind === 'episode' ? item.podcast : null;
  const seconds = item.gate ? undefined : item.episodeAudio?.seconds;
  if (!show && seconds === undefined) return intro;
  const t = ui(locale);
  // Sound alone: the button says how long it lasts, so the meta line counts no reading minutes.
  const article =
    intro.article && seconds !== undefined && !intro.recording
      ? { article: { ...intro.article, readingTime: null } }
      : {};
  return {
    ...intro,
    ...article,
    // An MP3 of its own is the listening version, with its own position (ADR 046 rule 4), so the
    // player does not offer the sound of the video beside it.
    ...(intro.recording && seconds !== undefined
      ? { recording: { ...intro.recording, listen: false } }
      : {}),
    hero: null,
    header: 'standard',
    ...(show
      ? {
          episode: {
            title: show.title,
            href: podcastPath(show.slug, locale, defaultLocale),
            cover: await deps.cover(show),
            position: episodePosition(show, locale),
            links: show.links,
            feed: sitePath(podcastFeedPath(show.slug, locale, defaultLocale)),
            support: show.support,
            // A reader with access to an episode that is not public hears it in their app.
            personal:
              item.access !== 'public' && !item.gate
                ? {
                    href: sitePath(deps.personalPath),
                    label: t('public.podcasts.personal.listen'),
                  }
                : null,
          },
        }
      : {}),
    ...(seconds === undefined
      ? {}
      : {
          audio: {
            play: episodePlayPath(item.id, locale),
            title: item.title,
            duration: seconds
              ? {
                  iso: isoDuration(seconds),
                  label: t('block.meta.duration').replace(
                    '{minutes}',
                    String(durationMinutes(seconds))
                  ),
                }
              : null,
          },
        }),
  };
}
