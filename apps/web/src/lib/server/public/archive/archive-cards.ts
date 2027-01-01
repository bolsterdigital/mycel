// What a list page of the site needs to draw the cards of `OverviewEntry`: the image resolved for the
// visitor, the address, the date as the page writes it and the recording's mark. A section's archive
// and a podcast's page share it.
//
// Rejected: a copy per page, in which one of them would miss the next field a card shows, and
// resolving images in core, which knows no address of a derivative.
import { contentPath, type ImagePlacement, type OverviewEntry } from '@mycel/core';
import { cardRecording } from '../../../blocks/recording.js';
import { resolveIntro, type ResolveSource } from '../../../blocks/resolve.js';
import { overviewWhen } from '../../../blocks/overview-when.js';
import { sitePath, type Site } from '../../site.js';

/** The image of a library file on this page, or null without one. */
export const archiveImage =
  (source: ResolveSource, locale: string) =>
  async (heroImageId?: string | null, heroPlacement?: ImagePlacement) =>
    heroImageId
      ? (
          await resolveIntro(
            source,
            { lead: null, heroImageId, heroAlt: null, heroPlacement },
            locale
          )
        ).hero
      : null;

export function archiveCards<T extends OverviewEntry>(
  site: Site,
  source: ResolveSource,
  entries: readonly T[],
  locale: string,
  timeZone: string
) {
  const image = archiveImage(source, locale);
  return Promise.all(
    entries.map(async (entry) => ({
      ...entry,
      href: sitePath(site, contentPath(entry, locale, site.tenant.defaultLocale)),
      image: await image(entry.imageId, entry.imagePlacement),
      date: overviewWhen({ event: null, date: entry.date }, locale, timeZone).date,
      recording: cardRecording(entry.recording, locale),
    }))
  );
}
export type ArchiveCard = Awaited<ReturnType<typeof archiveCards>>[number];
