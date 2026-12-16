// The previous and next episode under a public Video/audio article (MY-306 step 1 PR 3) as the
// page renders them: what core read with the item (`PublishedItem.episodes`), turned into
// site-root paths, each with the card's play mark and length, plus the link to the section's
// archive. Part of the page's ETag digest, so a newly published episode is a new tag on the one
// before it. A restricted neighbour shows as its teaser card does: title and "Members only".
// Rejected: the neighbours as two full cards (the row would compete with "Read more" under it;
// the brief asks for a title with play mark and length).

import { contentPath, type OverviewEntry, type PublishedItem } from '@mycel/core';
import type { RenderCardRecording } from '../../../blocks/model.js';
import { cardRecording } from '../../../blocks/recording.js';
import { sectionPath } from '../../../public/section-path.js';
import { ui } from '../../../../i18n/index.js';

export interface RenderEpisode {
  /** "Previous episode" or "Next episode", above the title. */
  kind: string;
  href: string;
  title: string;
  recording: RenderCardRecording | null;
  /** "Members only" on a restricted episode; else null. */
  restricted: string | null;
  /** Its published revision, so the digest moves when the episode is republished. */
  revisionId: string;
}

export interface RenderEpisodes {
  /** The navigation's name for assistive technology. */
  label: string;
  previous: RenderEpisode | null;
  next: RenderEpisode | null;
  /** "All episodes of <section>", to the section's archive in this locale. */
  all: { href: string; label: string };
}

/** Null when the item shows no navigation: not a Video/audio article in a section. */
export function renderEpisodes(
  item: Pick<PublishedItem, 'episodes' | 'section'>,
  locale: string,
  defaultLocale: string
): RenderEpisodes | null {
  if (!item.episodes || !item.section) return null;
  const t = ui(locale);
  const episode = (entry: OverviewEntry | null, kind: string): RenderEpisode | null =>
    entry && {
      kind,
      href: contentPath(entry, locale, defaultLocale),
      title: entry.title,
      recording: cardRecording(entry.recording, locale),
      restricted: entry.restricted ? t('block.overview.restricted') : null,
      revisionId: entry.revisionId,
    };
  return {
    label: t('public.episodes.label'),
    previous: episode(item.episodes.previous, t('public.episodes.previous')),
    next: episode(item.episodes.next, t('public.episodes.next')),
    all: {
      href: sectionPath(item.section.slug, locale, defaultLocale),
      label: t('public.episodes.all').replace('{section}', item.section.name),
    },
  };
}
