// The signed-in reader's own podcast addresses on the reader page (ADR 048 rules 1, 3 and 11):
// which podcasts they can follow in an app, and making, showing, renewing and ending the address of
// one. Everything goes through `reader.podcast_feed.list`, `.create` and `.delete`, which read the
// supporter of the session and nobody else; this module changes no rule of access.
//
// The address is a secret. It leaves this module in one place, `address`, which the page calls only
// to answer a form the reader posted; what a GET of the page holds is `mark`, a digest that names
// the address without opening anything. A renewal carries that mark, so a second post of the same
// form (a refresh, a stale tab) shows the address that stands instead of ending it again and
// silencing the app the reader just set up.
//
// A podcast is offered per locale (its episodes are read in one). The page's own locale goes first
// and the site's other locales follow, so a reader whose browser asks for English still finds a
// podcast that exists in Dutch alone. A locale with an exclusive episode wins from one where the feed
// merely stands: with a grant it stands in every locale (ADR 048 rule 5), so once the address exists
// the page's own locale would otherwise replace it by that of an empty feed. Where the feed only
// stands it is still offered, so the reader can end it.
//
// Rejected: the address in the page at every visit (it would sit in the browser's history view of
// a shared computer and in every copy of the page) and a renewal that redirects to a "show" button
// (two presses for what the reader asked once).

import { createHash } from 'node:crypto';
import { useCases, type Principal } from '@mycel/core';
import { personalPodcastPath } from '../../../public/podcast-path.js';
import { refusalOf } from '../../http/refuse.js';
import { runtime } from '../../runtime.js';
import { siteUrls, type Site } from '../../site.js';

export interface ReaderFeed {
  podcast: string;
  title: string;
  /** The locale the feed is read in; a form posts it back. */
  locale: string;
  /** A name for the address the reader has now, or null without one. Opens nothing. */
  mark: string | null;
}

interface Offered extends ReaderFeed {
  key: string | null;
  exclusive: boolean;
}

const markOf = (key: string): string =>
  createHash('sha256').update(`reader-feed-mark:${key}`).digest('hex').slice(0, 16);

/** The locales to look in: the page's first, then the site's others. */
const localesOf = (site: Site, locale: string): string[] => [
  locale,
  ...site.tenant.locales.filter((l) => l !== locale),
];

async function offered(site: Site, reader: Principal, locale: string): Promise<Offered[]> {
  const { invoker } = runtime();
  const found = new Map<string, Offered>();
  for (const lang of localesOf(site, locale)) {
    const { feeds } = await invoker.run(useCases.listReaderPodcastFeeds, reader, { locale: lang });
    for (const feed of feeds) {
      const earlier = found.get(feed.podcast);
      if (!earlier || (feed.exclusive && !earlier.exclusive))
        found.set(feed.podcast, { ...feed, locale: lang, mark: feed.key && markOf(feed.key) });
    }
  }
  return [...found.values()];
}

/** The podcasts this reader can follow in an app, without any address. */
export async function readerFeeds(
  site: Site,
  reader: Principal,
  locale: string
): Promise<ReaderFeed[]> {
  return (await offered(site, reader, locale)).map(({ podcast, title, locale, mark }) => ({
    podcast,
    title,
    locale,
    mark,
  }));
}

export interface ShownFeed {
  podcast: string;
  title: string;
  /** The whole address, for the reader's app. A secret of theirs. */
  address: string;
  outcome: 'shown' | 'made' | 'renewed';
}

async function address(site: Site, key: string): Promise<string> {
  return (await siteUrls(site))(personalPodcastPath(key, 'feed.xml'));
}

const gone = (error: unknown): null => {
  const { code } = refusalOf(error);
  // Nothing for this reader any more, or a site that changes nothing now (ADR 015 rule 7).
  if (code === 'not_found' || code === 'suspended') return null;
  throw error;
};

/**
 * The address of one podcast for the reader who asked: the one they have, or a new one. With
 * `renew` the standing address ends first, but only while it is still the one `renew` names.
 * Null when the podcast has nothing for this reader.
 */
export async function showReaderFeed(
  site: Site,
  reader: Principal,
  input: { podcast: string; locale: string; renew?: string }
): Promise<ShownFeed | null> {
  const { invoker } = runtime();
  try {
    const found = (await offered(site, reader, input.locale)).find(
      (feed) => feed.podcast === input.podcast
    );
    if (!found) return null;
    const { podcast, title, locale } = found;
    const renew = input.renew !== undefined && found.mark === input.renew;
    if (found.key && !renew)
      return { podcast, title, address: await address(site, found.key), outcome: 'shown' };
    const made = await invoker.run(useCases.createReaderPodcastFeed, reader, { podcast, locale });
    return {
      podcast,
      title,
      address: await address(site, made.key!),
      outcome: renew ? 'renewed' : 'made',
    };
  } catch (e) {
    return gone(e);
  }
}

/** End the reader's address of a podcast. Having none is fine. */
export async function endReaderFeed(reader: Principal, podcast: string): Promise<void> {
  try {
    await runtime().invoker.run(useCases.deleteReaderPodcastFeed, reader, { podcast });
  } catch (e) {
    gone(e);
  }
}
