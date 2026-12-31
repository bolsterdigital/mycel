// The pages of the podcasts (ADR 046 rules 6 and 7): one podcast with its episodes and news, and
// the list of all that are on. The registry decides what is public; this adapter resolves images,
// addresses and the validator. A podcast that can be followed by mail shows its signup form, which
// has a fresh timing token per visit, so that page has no ETag.
//
// Rejected: `/podcasts` with one podcast sending the visitor on to it (the address would change its
// meaning with the second podcast, and a redirect is kept).
import { createHash } from 'node:crypto';
import { anonymousPrincipal, MAX_PAGE_SIZE, useCases, type Visit } from '@mycel/core';
import { runtimeSource } from '../../../blocks/resolve.js';
import { languageLinks } from '../../../public/language-links.js';
import { podcastData } from '../../../public/podcast-data.js';
import { podcastFeedPath, podcastPath, podcastsPath } from '../../../public/podcast-path.js';
import { refuse, refusalOf } from '../../http/refuse.js';
import { runtime } from '../../runtime.js';
import { sitePath, siteTenant, siteUrls, type Site } from '../../site.js';
import { siteBar } from '../announcement/site-bar.js';
import { archiveCards, archiveImage } from '../archive/archive-cards.js';
import { cardPlaceholder } from '../chrome.js';
import { withArrival } from '../forms/arrival.js';
import { followForm } from '../forms/follow-form.js';
import { READER_FEEDS_PATH } from '../reader.js';
import { ogLocales } from '../share-locale.js';
import { siteBrand, siteChrome, siteNavigation, siteTheme } from '../theme.js';

export const PODCAST_PAGE_SIZE = 9;

const missing = (error: unknown): never => {
  if (refusalOf(error).code === 'not_found') refuse(404);
  throw error;
};

function reading(site: Site, visit: Visit) {
  const { invoker, uow } = runtime();
  const { defaultLocale, name: siteName } = site.tenant;
  const reader = anonymousPrincipal(siteTenant(site), ['content:read', 'forms:read', 'media:read']);
  const source = withArrival(runtimeSource({ siteName, invoker, uow, reader, defaultLocale }), {
    uow,
    reader,
    visit,
  });
  return { invoker, reader, source };
}

/** What every page of the site has around its content, and the ETag over both. */
async function framed<T extends object>(
  site: Site,
  locale: string,
  path: (locale: string) => string,
  offset: number,
  view: T
) {
  const { locales, defaultLocale } = site.tenant;
  const [absolute, theme, chrome, navigation, brand] = await Promise.all([
    siteUrls(site),
    siteTheme(site),
    siteChrome(site),
    siteNavigation(site, locale),
    siteBrand(site),
  ]);
  const page = {
    ...view,
    locale,
    base: sitePath(site, ''),
    navigationLanguages: languageLinks(
      locales.map((lang) => ({ hreflang: lang, href: sitePath(site, path(lang)) }))
    ),
    // In the view, so its ETag knows the bar this page shows, or its absence (ADR 045 rule 10).
    announcement: await siteBar(site, locale, { path: path(locale) }),
    head: {
      share: ogLocales(locale, locales),
      canonical: absolute(path(locale)) + (offset ? `?offset=${offset}` : ''),
      alternates: offset
        ? []
        : [
            ...locales.map((lang) => ({ hreflang: lang, href: absolute(path(lang)) })),
            { hreflang: 'x-default', href: absolute(path(defaultLocale)) },
          ],
    },
  };
  const digest = createHash('sha256')
    .update(
      JSON.stringify({ page, theme: theme.hash, chrome, navigation, brand, access: site.access })
    )
    .digest('base64url');
  return { view: page, etag: `"podcast:${digest}"` };
}

export async function loadPodcastPage(
  site: Site,
  slug: string,
  locale: string,
  offset: number,
  visit: Visit
) {
  const { invoker, reader, source } = reading(site, visit);
  const { defaultLocale } = site.tenant;
  const { podcast, episodes, news, nextOffset } = await invoker
    .run(useCases.getPublicPodcast, reader, { slug, locale, offset, limit: PODCAST_PAGE_SIZE })
    .catch(missing);
  const { timeZone } = (await invoker.run(useCases.getSiteGeneral, reader, {})).value;
  const path = (lang: string) => podcastPath(slug, lang, defaultLocale);
  const href = (start: number) =>
    `${sitePath(site, path(locale))}${start ? `?offset=${start}` : ''}`;
  const cards = <T extends (typeof news)[number]>(entries: readonly T[]) =>
    archiveCards(site, source, entries, locale, timeZone);
  const [cover, shown, announced, placeholder, absolute] = await Promise.all([
    archiveImage(source, locale)(podcast.imageId, podcast.imagePlacement),
    cards(episodes),
    cards(news),
    cardPlaceholder(site, sitePath(site, '')),
    siteUrls(site),
  ]);
  const shareImage = cover && absolute(cover.src);
  const follow = await followForm(source, podcast, { site, locale, timeZone });
  const page = await framed(site, locale, path, offset, {
    podcast,
    follow,
    maker: podcast.maker ?? site.tenant.name,
    cover,
    episodes: shown,
    news: announced,
    placeholder,
    shareImage,
    // The first page is the podcast's own address; a later one only lists older episodes.
    structured: offset
      ? null
      : podcastData(podcast, site.tenant.name, shareImage, { locale, defaultLocale, absolute }),
    feed: sitePath(site, podcastFeedPath(slug, locale, defaultLocale)),
    // Where a member makes an address of their own (ADR 048), named while this page lists an
    // episode for members. It says where to go, never whether anybody has one (rule 8).
    personal: shown.some((card) => card.restricted) ? sitePath(site, READER_FEEDS_PATH) : null,
    previous: offset ? href(offset - PODCAST_PAGE_SIZE) : null,
    next: nextOffset === null ? null : href(nextOffset),
  });
  return follow ? { ...page, etag: null } : page;
}

/** Every podcast that is on, in one locale. */
export async function publicPodcasts(site: Site, locale: string) {
  const { invoker } = runtime();
  const reader = anonymousPrincipal(siteTenant(site), ['content:read']);
  const podcasts = [];
  let after: string | undefined;
  do {
    const page = await invoker.run(useCases.listPublicPodcasts, reader, {
      locale,
      after,
      limit: MAX_PAGE_SIZE,
    });
    podcasts.push(...page.podcasts);
    after = page.next ?? undefined;
  } while (after);
  return podcasts;
}

/** The page of all podcasts; not found while none is on, so a site without one has no empty page. */
export async function loadPodcastsPage(site: Site, locale: string, visit: Visit) {
  const { source } = reading(site, visit);
  const { defaultLocale } = site.tenant;
  const listed = await publicPodcasts(site, locale);
  if (!listed.length) refuse(404);
  const image = archiveImage(source, locale);
  const podcasts = await Promise.all(
    listed.map(async ({ slug, title, description, imageId, imagePlacement }) => ({
      slug,
      title,
      description,
      href: sitePath(site, podcastPath(slug, locale, defaultLocale)),
      image: await image(imageId, imagePlacement),
    }))
  );
  return framed(site, locale, (lang) => podcastsPath(lang, defaultLocale), 0, {
    podcasts,
    placeholder: await cardPlaceholder(site, sitePath(site, '')),
  });
}
