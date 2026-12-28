// The registry projects the archive. This adapter resolves images, site URLs and validators;
// rejected: reading editorial revisions or projecting teasers again in the web application.
// While the section can be followed by mail (MY-318) its signup form renders as an ordinary form
// block, so the page has a fresh timing token per visit and no ETag, like an item with a form
// (public-page.ts).
import { createHash } from 'node:crypto';
import {
  anonymousPrincipal,
  contentPath,
  useCases,
  type ImagePlacement,
  type Visit,
} from '@mycel/core';
import {
  resolveDocument,
  resolveIntro,
  runtimeSource,
  overviewWhen,
} from '../../blocks/resolve.js';
import { cardRecording } from '../../blocks/recording.js';
import { languageLinks } from '../../public/language-links.js';
import { sectionPath } from '../../public/section-path.js';
import { refusalOf, refuse } from '../http/refuse.js';
import { runtime } from '../runtime.js';
import { sitePath, siteTenant, siteUrls, type Site } from '../site.js';
import { siteBar } from './announcement/site-bar.js';
import { withArrival } from './forms/arrival.js';
import { podcastPath } from './podcast/feed.js';
import { feedLinks } from './text/feed.js';
import { hasForm } from './has-form.js';
import { ogLocales } from './share-locale.js';
import { cardPlaceholder } from './chrome.js';
import { siteBrand, siteChrome, siteNavigation, siteTheme } from './theme.js';

export const SECTION_PAGE_SIZE = 9;

export async function loadSectionPage(
  site: Site,
  slug: string,
  locale: string,
  offset: number,
  visit: Visit
) {
  const { invoker, uow } = runtime();
  const { defaultLocale, locales, name } = site.tenant;
  const reader = anonymousPrincipal(siteTenant(site), ['content:read', 'forms:read', 'media:read']);
  const result = await invoker
    .run(useCases.getPublicSection, reader, { slug, locale, offset, limit: SECTION_PAGE_SIZE })
    .catch((error: unknown) => {
      if (refusalOf(error).code === 'not_found') refuse(404);
      throw error;
    });
  const source = withArrival(
    runtimeSource({ siteName: name, invoker, uow, reader, defaultLocale }),
    { uow, reader, visit }
  );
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
  const follow = section.follow
    ? await resolveDocument(
        source,
        {
          locale,
          title: section.title,
          blocks: [
            {
              id: 'follow-by-mail',
              type: 'form',
              version: 1,
              props: { formId: section.follow.formId, variant: 'card', width: 'content' },
            },
          ],
        },
        { base, fallbackLocale: defaultLocale, timeZone }
      )
    : null;
  const path = (lang: string) => sectionPath(slug, lang, defaultLocale);
  const podcast = section.podcast ? sitePath(site, podcastPath(slug, locale, defaultLocale)) : null;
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
    podcast,
    locale,
    cover,
    articles,
    follow: follow && hasForm(follow) ? follow : null,
    placeholder,
    base,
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
      feeds: [
        ...(podcast
          ? [{ type: 'application/rss+xml', href: podcast, title: `${section.title} (podcast)` }]
          : []),
        ...feedLinks(site, locale, `/sections/${slug}/`, `${name}: ${section.title}`),
      ],
    },
    previous: offset ? pageHref(offset - SECTION_PAGE_SIZE) : null,
    next: result.nextOffset === null ? null : pageHref(result.nextOffset),
  };
  if (view.follow) return { view, etag: null };
  const digest = createHash('sha256')
    .update(
      JSON.stringify({ view, theme: theme.hash, chrome, navigation, brand, access: site.access })
    )
    .digest('base64url');
  return { view, etag: `"section:${digest}"` };
}
