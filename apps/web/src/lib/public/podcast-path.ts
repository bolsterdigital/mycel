// The addresses of a site's podcasts (ADR 046 rule 6): one page with all of them, a page per podcast
// and its feed under it. The locale stands in front, as in every public address.
import { localePrefix } from './section-path.js';

export const podcastsPath = (locale: string, defaultLocale: string): string =>
  `${localePrefix(locale, defaultLocale)}/podcasts`;

export const podcastPath = (slug: string, locale: string, defaultLocale: string): string =>
  `${podcastsPath(locale, defaultLocale)}/${slug}`;

export const podcastFeedPath = (slug: string, locale: string, defaultLocale: string): string =>
  `${podcastPath(slug, locale, defaultLocale)}/feed.xml`;
