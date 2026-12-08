// The registry projects the archive. This adapter resolves images, site URLs and validators;
// rejected: reading editorial revisions or projecting teasers again in the web application.
import { createHash } from 'node:crypto';
import { anonymousPrincipal, contentPath, useCases, type ImagePlacement } from '@mycel/core';
import { resolveIntro, runtimeSource, overviewWhen } from '../../blocks/resolve.js';
import { cardRecording } from '../../blocks/recording.js';
import { languageLinks } from '../../public/language-links.js';
import { sectionPath } from '../../public/section-path.js';
import { refusalOf, refuse } from '../http/refuse.js';
import { runtime } from '../runtime.js';
import { sitePath, siteTenant, siteUrls, type Site } from '../site.js';
import { feedLinks } from './text/feed.js';
import { ogLocales } from './share-locale.js';
import { cardPlaceholder } from './chrome.js';
import { siteBrand, siteChrome, siteNavigation, siteTheme } from './theme.js';

export const SECTION_PAGE_SIZE = 9;

export async function loadSectionPage(site: Site, slug: string, locale: string, offset: number) {
  const { invoker, uow } = runtime();
  const { defaultLocale, locales, name } = site.tenant;
  const reader = anonymousPrincipal(siteTenant(site), ['content:read', 'media:read']);
  const result = await invoker
    .run(useCases.getPublicSection, reader, { slug, locale, offset, limit: SECTION_PAGE_SIZE })
    .catch((error: unknown) => {
      if (refusalOf(error).code === 'not_found') refuse(404);
      throw error;
    });
  const source = runtimeSource({ invoker, uow, reader, defaultLocale });
  const image = async (id?: string | null, placement?: ImagePlacement) =>
    id
      ? (
          await resolveIntro(
            source,
            {
              lead: null,
              heroImageId: id,
              heroAlt: null,
              heroPlacement: placement,
            },
            locale
          )
        ).hero
      : null;
  const { section } = result;
  const timeZone = (await invoker.run(useCases.getSiteGeneral, reader, {})).value.timeZone;
  const base = sitePath(site, '');
  const [cover, articles, placeholder, absolute, theme, chrome, navigation, brand] =
    await Promise.all([
      image(section.imageId, section.imagePlacement),
      Promise.all(
        result.articles.map(async (article) => ({
          ...article,
          href: sitePath(site, contentPath(article, locale, defaultLocale)),
          image: await image(article.imageId, article.imagePlacement),
          date: overviewWhen({ event: null, date: article.date }, locale, timeZone).date,
          recording: cardRecording(article.recording, locale),
        }))
      ),
      cardPlaceholder(site, base),
      siteUrls(site),
      siteTheme(site),
      siteChrome(site),
      siteNavigation(site, locale),
      siteBrand(site),
    ]);
  const path = (lang: string) => sectionPath(slug, lang, defaultLocale);
  const pageHref = (start: number) =>
    `${sitePath(site, path(locale))}${start ? `?offset=${start}` : ''}`;
  const view = {
    navigationLanguages: languageLinks(
      locales.map((lang) => ({
        hreflang: lang,
        href: sitePath(site, path(lang)),
      }))
    ),
    section,
    locale,
    cover,
    articles,
    placeholder,
    base,
    head: {
      share: ogLocales(locale, locales),
      canonical: absolute(path(locale)) + (offset ? `?offset=${offset}` : ''),
      alternates: offset
        ? []
        : [
            ...locales.map((lang) => ({ hreflang: lang, href: absolute(path(lang)) })),
            { hreflang: 'x-default', href: absolute(path(defaultLocale)) },
          ],
      feeds: feedLinks(site, locale, `/sections/${slug}/`, `${name}: ${section.title}`),
    },
    previous: offset ? pageHref(offset - SECTION_PAGE_SIZE) : null,
    next: result.nextOffset === null ? null : pageHref(result.nextOffset),
  };
  const digest = createHash('sha256')
    .update(
      JSON.stringify({ view, theme: theme.hash, chrome, navigation, brand, access: site.access })
    )
    .digest('base64url');
  return { view, etag: `"section:${digest}"` };
}
