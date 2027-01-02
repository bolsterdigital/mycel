// Every content path of a site (brief #8c § 8): pages, the homepage, articles and the thank-you
// page after a form post, with the locale prefix for a non-default locale. The grammar is
// `parseContentPath` (lib/server/public/content-route.ts); this file only turns it into a
// response, and runs the native form post of a page's form (`public/forms/form-submit.ts`; ADR 009: works
// without JavaScript; validation happens on the server, in the core use case). The tenant is
// `locals.site` (hooks.server.ts):
// the hostname, or the dev path form; `params.tenant` is the slug the reroute hook put there and
// is never read (ADR 014). `confirm`, `media` and `_theme` are routes of their own and win over
// this one. A path that serves nothing may be an item's old address (`forwardOldAddress`).
//
// Caching (§ 9): a published item is `public` with a strong ETag (hooks.server.ts answers the
// 304), except an item with a form, which is `no-store` without a validator so every visitor
// gets a fresh timing token (public-page.ts); a form post's answer and the thank-you page are
// `no-store`. A public item reads no cookie. A restricted item reads the reader cookie, varies
// on it, and answers a request that carries one `private, no-store` (`itemCacheHeaders`).

import { isHttpError, redirect } from '@sveltejs/kit';
import { OVERVIEW_MAX_PAGE, blockAnchor, contentPath } from '@mycel/core';
import { ui } from '../../../../../i18n/index.js';
import {
  donationPath,
  localeOf,
  parseContentPath,
  plainSitePath,
  thanksPath,
} from '#lib/server/public/content-route.js';
import {
  confirmationPath,
  placedForms,
  readConfirmation,
  specialConfirmationPath,
} from '#lib/server/public/forms/confirmation.js';
import { campaignThanksPath, shareLinks } from '#lib/server/public/campaigns/thanks.js';
import { recover, takeRecovery } from '#lib/server/public/forms/recovery.js';
import { refusedPost, submitPublicForm, thanked } from '#lib/server/public/forms/form-submit.js';
import { NO_STORE, itemCacheHeaders } from '#lib/server/http/http-cache.js';
import { forwardOldAddress } from '#lib/server/public/old-address.js';
import { loadPublicItem } from '#lib/server/public/public-page.js';
import { feedLinks } from '#lib/server/public/text/feed.js';
import { searchQuery } from '#lib/server/public/search-page.js';
import { pageviewTag } from '#lib/server/public/scripts/analytics.js';
import { pagePlacement } from '#lib/server/public/scripts/integrations.js';
import { overviewQuery, readVacancyFilters } from '#lib/blocks/overview-filters.js';
import { withMoment } from '#lib/blocks/recording.js';
import { absoluteSiteUrl, requireSite, sitePath, siteTenant } from '#lib/server/site.js';
import type { Actions, PageServerLoad } from './$types';
import { refuse } from '#lib/server/http/refuse.js';

/** The site, the item route and the locale of a request, or a 404. */
function target(locals: App.Locals, params: { locale?: string; path: string }) {
  const site = requireSite(locals);
  const route = parseContentPath(params.path);
  const locale = localeOf(params.locale, site.tenant);
  if (!route || !locale) refuse(404);
  return { site, route, locale };
}

/**
 * The page of an overview's archive (`?p=2`): absent is 1; anything but 2 to 100 in plain
 * digits is a 404, so one list has one address per page.
 */
function pageOf(url: URL): number {
  const p = url.searchParams.get('p');
  if (p === null) return 1;
  if (!/^[1-9]\d{0,2}$/.test(p) || Number(p) < 2 || Number(p) > OVERVIEW_MAX_PAGE) refuse(404);
  return Number(p);
}

export const load: PageServerLoad = async ({
  params,
  locals,
  request,
  setHeaders,
  url,
  cookies,
}) => {
  const { site, route, locale } = target(locals, params);
  if (route.thanks) setHeaders({ 'cache-control': NO_STORE, 'x-robots-tag': 'noindex' });
  const view = await loadPublicItem(
    site,
    route,
    locale,
    route.thanks ? 1 : pageOf(url),
    cookies,
    route.thanks ? undefined : readVacancyFilters(url.searchParams),
    route.thanks ? undefined : { referrer: request.headers.get('referer'), url },
    route.thanks ? undefined : searchQuery(url.searchParams.get('q'))
  ).catch(async (e: unknown) => {
    // Nothing published here: an old address of an item forwards to it.
    if (isHttpError(e, 404) && !route.thanks)
      await forwardOldAddress(site, route, locale, url, setHeaders);
    throw e;
  });
  if (!route.thanks && view.head.noindex) setHeaders({ 'x-robots-tag': 'noindex' });
  const canonicalPath = contentPath(view.item, locale, site.tenant.defaultLocale);
  const canonicalHere = sitePath(site, canonicalPath);
  if (
    !route.thanks &&
    (request.method === 'GET' || request.method === 'HEAD') &&
    url.pathname !== canonicalHere &&
    view.item.archiveSlugs?.[locale]
  ) {
    redirect(301, canonicalHere + url.search);
  }
  const filterBlock = view.model.blocks.find((block) => block.type === 'overview' && block.filters);
  if (!route.thanks && filterBlock?.type === 'overview' && filterBlock.filters) {
    const query = overviewQuery(filterBlock.filters.selection, url.searchParams);
    const search = query.size ? `?${query}` : '';
    if (search !== url.search) {
      setHeaders({ 'cache-control': NO_STORE });
      redirect(307, sitePath(site, filterBlock.filters.action) + search);
    }
  }
  locals.lang = locale;
  const t = ui(locale);

  if (route.thanks) {
    const forms = placedForms([...view.model.blocks, ...(view.prefooter?.model.blocks ?? [])]);
    const requestedForm = url.searchParams.get('form');
    // A campaign's landing page thanks in its campaign layout (ADR 038 rule 8): the count, share
    // links to the landing page and a way back to where the visitor signed (`campaigns/thanks.ts`).
    if (view.model.campaign && !requestedForm) {
      const here = contentPath(view.item, locale, site.tenant.defaultLocale);
      const address = await absoluteSiteUrl(site, here);
      return {
        view: 'campaign-thanks' as const,
        title: view.model.title,
        model: { ...view.model, campaign: { ...view.model.campaign, form: null } },
        intro: withMoment(view.intro, url.search),
        message: view.model.campaign.form?.thankYou ?? '',
        share: {
          title: t('thanks.share.title'),
          links: shareLinks(view.model.title, address, t),
          address,
          addressLabel: t('thanks.share.link'),
        },
        back: {
          href: sitePath(site, plainSitePath(url.searchParams.get('back')) ?? here),
          label: t('thanks.back'),
        },
      };
    }
    // A unique legacy link may redirect to a public confirmation. A private body still
    // uses this address with the same reader access as the item itself.
    const form = requestedForm
      ? forms.get(requestedForm)
      : forms.size === 1
        ? [...forms.values()][0]
        : null;
    if (!form) refuse(404);
    const confirmation = await readConfirmation(siteTenant(site), form.formId, locale, route);
    const here = contentPath(view.item, locale, site.tenant.defaultLocale);
    if (
      confirmation.status === 'active' &&
      confirmation.placement.type === route.type &&
      confirmation.placement.slug === route.slug
    )
      redirect(
        302,
        sitePath(site, confirmationPath(form.formId, locale, site.tenant.defaultLocale)) +
          '?' +
          new URLSearchParams({ back: here })
      );
    const privatePlacement =
      view.restricted && !view.gate && placedForms(view.model.blocks).has(form.formId);
    if (confirmation.status !== 'payment' && !privatePlacement) refuse(404);
    return {
      view: 'thanks' as const,
      title: privatePlacement ? t('thanks.heading') : view.model.title,
      message: form.thankYou,
      back: {
        href: sitePath(site, here),
        label: t('thanks.back'),
      },
    };
  }

  // A failed post re-renders the page with the visitor's answers: never for a shared cache.
  const read = request.method === 'GET' || request.method === 'HEAD';
  const recovery = request.method === 'GET' ? takeRecovery(site.tenant.id, url, cookies) : null;
  setHeaders(
    recovery
      ? { 'cache-control': 'private, no-store' }
      : itemCacheHeaders(read ? view : { ...view, etag: null })
  );
  // The players this page may load on a click, the tag manager it may load after consent, and
  // their origins for the CSP (integrations.ts).
  const response = { method: request.method, status: 200, url, thanks: false };
  const blocks = [...view.model.blocks, ...(view.prefooter?.model.blocks ?? [])];
  const { embeds, consent, sources } = await pagePlacement(
    site,
    response,
    view.item,
    locale,
    blocks
  );
  if (sources) locals.pageSources = sources;
  const intro = withMoment(view.intro, url.search);
  const editionDate = view.item.edition ? intro.meta?.date : null;
  if (editionDate && intro.meta)
    intro.meta =
      intro.meta.byline || intro.meta.sections.length ? { ...intro.meta, date: null } : null;
  return {
    view: 'item' as const,
    recovery,
    model: view.model,
    prefooter: view.prefooter,
    announcement: view.announcement,
    dossiers: view.dossiers,
    employer: view.employer,
    readMore: view.readMore,
    episodes: view.episodes,
    archiveFeeds: view.item.archiveList
      ? feedLinks(site, locale, `/${view.item.archiveSlugs![locale]}/`, view.item.title)
      : [],
    edition: view.item.edition
      ? {
          date: view.item.edition.date,
          dateLabel: editionDate?.label ?? view.item.edition.date,
          // The element the form renders with; a form that can no longer be used renders none.
          signup: view.model.blocks.some(
            (block) =>
              block.id === view.item.edition!.signup && block.type === 'form' && !!block.form
          )
            ? blockAnchor(view.item.edition.signup!)
            : null,
          archive: view.item.edition.archive
            ? sitePath(
                site,
                contentPath(
                  { type: 'page', slug: view.item.edition.archive },
                  locale,
                  site.tenant.defaultLocale
                )
              )
            : null,
          previous: view.item.edition.previous
            ? {
                title: view.item.edition.previous.title,
                href: sitePath(
                  site,
                  contentPath(
                    {
                      type: 'article',
                      slug: view.item.edition.previous.slug,
                      archiveSlugs: view.item.archiveSlugs,
                    },
                    locale,
                    site.tenant.defaultLocale
                  )
                ),
              }
            : null,
          next: view.item.edition.next
            ? {
                title: view.item.edition.next.title,
                href: sitePath(
                  site,
                  contentPath(
                    {
                      type: 'article',
                      slug: view.item.edition.next.slug,
                      archiveSlugs: view.item.archiveSlugs,
                    },
                    locale,
                    site.tenant.defaultLocale
                  )
                ),
              }
            : null,
        }
      : null,
    gate: view.gate,
    // A tag manager and a field for an address never share a page (docs/reference/integrations.md):
    // there the message leads to the page with the form.
    message: consent && view.message ? { ...view.message, signup: null } : view.message,
    intro,
    corrections: view.corrections,
    dropCap: view.dropCap,
    readingProgress: view.item.type === 'article',
    readingSupport:
      view.item.type === 'article' &&
      !view.restricted &&
      view.model.blocks.some((block) => block.type === 'cta' && block.continueReading),
    head: view.head,
    structured: view.structured,
    // Only a successful GET of a published public item counts (analytics.ts).
    pageview: await pageviewTag(site, response, view.item, locale),
    embeds,
    consent,
    errorPrefix: t('error.prefix'),
  };
};

export const actions: Actions = {
  default: async ({ params, request, locals, getClientAddress, cookies, url }) => {
    const { site, route, locale } = target(locals, params);
    if (route.thanks) refuse(404);
    const { tenant } = site;
    const data = await request.formData();
    const here = contentPath(route, locale, tenant.defaultLocale);
    const submitted = await submitPublicForm({
      site,
      locale,
      data,
      here,
      clientAddress: getClientAddress(),
      // Only a donation form reads it: where the provider sends the visitor back, in the
      // page's locale, with the page to try again from (`donation/[token]`).
      returnUrl: `${await absoluteSiteUrl(site, donationPath(locale, tenant.defaultLocale))}{token}?back=${encodeURIComponent(here)}`,
    });
    if ('failure' in submitted) return submitted.failure;
    const { formId, result } = submitted;

    // A gift goes to its return page, which sends the visitor on to the provider's checkout
    // (`?pay=1`): CSP `form-action 'self'` refuses a form post that redirects to another origin,
    // and a provider's checkout is one. One the provider settled at once shows its outcome.
    if (result.status === 'accepted' && result.token !== undefined)
      redirect(
        303,
        sitePath(
          site,
          `${donationPath(locale, tenant.defaultLocale)}${encodeURIComponent(result.token)}?${new URLSearchParams({ ...(result.checkoutUrl ? { pay: '1' } : {}), back: here })}`
        )
      );

    // A campaign's form thanks on its landing page (ADR 038 rule 8), read from the page as the
    // visitor saw it.
    if (thanked(result)) {
      const view = await loadPublicItem(site, route, locale, 1, cookies).catch(() => null);
      const campaign =
        view && campaignThanksPath(view.model, view.prefooter?.model.blocks ?? [], formId, here);
      if (campaign) redirect(303, sitePath(site, campaign));

      const special =
        view &&
        placedForms([...view.model.blocks, ...(view.prefooter?.model.blocks ?? [])]).has(formId)
          ? await specialConfirmationPath(site, formId, locale, route)
          : null;
      if (!special && view?.restricted && !view.gate && placedForms(view.model.blocks).has(formId))
        redirect(
          303,
          sitePath(site, thanksPath(route, locale, tenant.defaultLocale)) +
            '?' +
            new URLSearchParams({ form: formId })
        );
      const destination =
        special ??
        confirmationPath(formId, locale, tenant.defaultLocale) +
          '?' +
          new URLSearchParams({ back: here });
      redirect(303, sitePath(site, destination));
    }
    const failure = refusedPost(submitted, data, locale);
    if (failure.status === 400) recover(site.tenant.id, url, cookies, failure.data);
    return failure;
  },
};
