// Public tenant pages are server-rendered HTML with no client-side JavaScript (ADR 009 rules 1
// and 4): forms post natively and the server answers with a full page. Rejected: hydrating and
// progressively enhancing with `use:enhance`; nothing on these pages needs it yet.
//
// The chrome and its footer credit (ADR 015 rule 5) come from `chromeModel`, which the item
// previews share, so the layout only renders what it is given. So does the theme
// stylesheet (brief #8c § 3): its hashed path and the fonts to preload. On a path with a language
// in it that is the chrome's too (brief #8c § 8), so a cached page never depends on
// Accept-Language; elsewhere (`confirm`) it is negotiated like the page itself. The browser's
// `theme-color` per mode is the theme's `body` background, and the icon is the site's own logo
// (the chrome's); a site without a logo links an empty icon, so the browser makes no request
// (not even the implicit `/favicon.ico`). Rejected: a generated icon or a platform default,
// which would show a mark the site never chose. The touch icon is that same logo, squared on the
// light background, and the manifest names it; a site that reserves text and data mining
// says so in a TDMRep meta, beside the same choice in its robots.txt.
//
// A route that stays open on a closed site (a confirmation, leaving a newsletter) has none of
// this: no name, menu, logo or colours, because those are what the site filled in (ADR 047
// rule 4). It keeps the page's own words in the visitor's language.
//
// `team` is the bar under the page for who views the site with a pass, and null for everybody else
// (ADR 047 rule 11).
import { aiPolicy, negotiateLocale } from '@mycel/core';
import { chromeModel } from '#lib/server/public/chrome.js';
import { teamBar } from '#lib/server/public/closed/bar.js';
import { hasLocaleInPath, localeOf } from '#lib/server/public/content-route.js';
import { feedLinks } from '#lib/server/public/text/feed.js';
import { sitePath } from '#lib/server/site.js';
import {
  iconPath,
  siteBrand,
  siteGeneral,
  siteTheme,
  themePath,
} from '#lib/server/public/theme.js';
import { SITE_FONT_PREFIX } from '#lib/theme/tokens.js';
import type { LayoutServerLoad } from './$types';

export const csr = false;

/**
 * The routes that name the site's own feeds in their head. A podcast's page names only the podcast's:
 * an app that is given the page looks there for what to subscribe to.
 */
const FEEDS_ROUTE =
  /\/\[\[locale=locale\]\]\/(?:\[\.\.\.path\]|(?:people|sections)\/\[slug\]|search)$/;

/** What a page of no site, or of a site that shows nothing of itself, goes without. */
const BARE = { credit: null, theme: null, chrome: null, feeds: [], siteHead: null, team: null };

export const load: LayoutServerLoad = async (event) => {
  const { locals, request, params, route, setHeaders } = event;
  const site = locals.site;
  if (!site) return { ...BARE, locale: 'en' };
  if (locals.closed === 'open-route') {
    setHeaders({ vary: 'accept-language' });
    const locale = negotiateLocale(
      request.headers.get('accept-language'),
      site.tenant.locales,
      site.tenant.defaultLocale
    );
    locals.lang ??= locale;
    return { ...BARE, locale };
  }
  const [{ hash, preload, colors, transitions }, { logo }, general] = await Promise.all([
    siteTheme(site),
    siteBrand(site),
    siteGeneral(site),
  ]);
  const theme = {
    href: sitePath(site, themePath(hash)),
    // An uploaded face (MY-302) lives below the site; a catalogue file is absolute.
    preload: preload.map((p) => (p.startsWith(SITE_FONT_PREFIX) ? sitePath(site, p) : p)),
    colors,
    transitions,
  };
  const head = {
    manifest: sitePath(site, '/manifest.webmanifest'),
    touchIcon: logo.active ? sitePath(site, iconPath(logo.version, colors.light, 180)) : null,
    tdmReservation: aiPolicy(general.aiUse).tdmReservation,
  };
  const localeInPath = hasLocaleInPath(route.id);
  if (!localeInPath) setHeaders({ vary: 'accept-language' });
  const locale = localeInPath
    ? (localeOf(params.locale, site.tenant) ?? site.tenant.defaultLocale)
    : negotiateLocale(
        request.headers.get('accept-language'),
        site.tenant.locales,
        site.tenant.defaultLocale
      );
  // A page that loads sets this itself; one that fails still gets `lang` from here.
  locals.lang ??= locale;
  // The site's feeds in the page's language, so a reader finds them from any content page.
  const feeds = FEEDS_ROUTE.test(route.id ?? '')
    ? feedLinks(site, locale, '/', site.tenant.name)
    : [];
  const [chrome, team] = await Promise.all([
    chromeModel(site, locale, sitePath(site, '')),
    teamBar(event, site),
  ]);
  return { theme, locale, feeds, siteHead: head, ...chrome, team };
};
