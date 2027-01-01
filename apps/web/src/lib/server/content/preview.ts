// The admin preview (TODO #11, brief content-editor § A1 § 2, ADR 020 rule 8): one revision of an
// item in one locale through the real renderer, on the platform origin. The admin never runs on
// a tenant hostname (ADR 014), so the site's theme, media and links get their own routes under
// `/admin/<slug>/preview/`, and that prefix is the render model's `base`. Every route checks the
// operator's membership; the item itself is read under the operator's principal (RLS), so
// another site's id is a 404.
//
// References (forms, media, links to other items) are resolved by the same anonymous site reader
// as the public pages: a preview shows what a visitor would see once this revision is published,
// and only the revision differs. Rejected: resolving with the operator's principal (a draft
// linked from the preview would look public), and the tenant's hostname for preview assets (CSP
// and a cross-origin load per image).

import {
  articleView,
  publishedAuthors,
  publicSections,
  CampaignCardReason,
  anonymousPrincipal,
  effectiveImages,
  projectDocument,
  projectEvent,
  wallClock,
  withRegistration,
  publishedVacancy,
  type ContentDocument,
  type TenantInfo,
  type Principal,
  useCases,
  hidesTitle,
} from '@mycel/core';
import { sectionPath } from '../../public/section-path.js';
import { siteFontHref } from '../../theme/tokens.js';
import { vacancyFacts } from '../../public/vacancy.js';
import { renderEvent } from '../../blocks/event/render.js';
import { renderMeta } from '../../blocks/resolve.js';
import { PRIVATE_NO_STORE } from '../http/http-cache.js';
import type { SiteTheme } from '../public/theme.js';
import { runtime } from '../runtime.js';
import { sitePath, siteTenant, type Site } from '../site.js';
import { ui } from '../../../i18n/index.js';

/** The response headers of every preview route: never cached, never indexed. */
export const PREVIEW_HEADERS = {
  'cache-control': PRIVATE_NO_STORE,
  'x-robots-tag': 'noindex',
} as const;

export const previewBase = (slug: string): string => `/admin/${slug}/preview`;

/** The tenant's site in the path form, for the theme and the resolver. */
export async function previewSite(tenant: TenantInfo): Promise<Site> {
  return { tenant, form: 'path', access: await runtime().identity.tenantAccess(tenant.id) };
}

/** The site's stylesheet and fonts for the head of a preview page, on the admin's own origin. */
export const previewTheme = (theme: SiteTheme, base: string) => ({
  href: `${base}/_theme/${theme.hash}.css`,
  preload: theme.preload.map((p) => siteFontHref(p, base)),
});

/** The visitor a published page is read as (lib/server/public/public-page.ts). */
export const siteReader = (site: Site) =>
  anonymousPrincipal(siteTenant(site), ['content:read', 'forms:read', 'media:read']);

/**
 * The blocks of a revision in one locale, with an event's form under them as the public page
 * places it (`withRegistration`).
 */
export async function previewDocument(reader: Principal, doc: ContentDocument, locale: string) {
  const { title, blocks } = projectDocument(doc, locale);
  if (doc.type !== 'page' || !doc.event?.registration) return { title, blocks, registration: null };
  const { invoker } = runtime();
  const { timeZone } = (await invoker.run(useCases.getSiteGeneral, reader, {})).value;
  return { title, ...withRegistration(doc, blocks, locale, wallClock(new Date(), timeZone)) };
}

/**
 * The document header of a revision in one locale, as the public page gets it (#86, #105): lead,
 * hero, an article's header choice and meta line. Authors and section are read as the editor
 * looking at the preview, since those use cases are not open to the anonymous site reader; only
 * the names reach the page, and one that no longer resolves is left out. The date is the live one,
 * or today for what is not live yet: what the line would say if it were published now.
 */
export async function introOf(
  reader: Principal,
  doc: ContentDocument,
  locale: string,
  publishedAt: string | null,
  site: Site,
  slug: string
) {
  const header = {
    lead: doc.lead?.[locale] ?? null,
    heroImageId: effectiveImages(doc).hero.mediaId,
    heroAlt: doc.heroAlt?.[locale] ?? null,
    heroPlacement: doc.heroPlacement,
  };
  if (doc.type !== 'article') {
    // The site's zone only names the offset in structured data; the header shows the wall clock.
    const event = projectEvent(doc, locale, 'UTC');
    const { registration } = await previewDocument(reader, doc, locale);
    const vacancy =
      doc.profile === 'vacancy'
        ? await runtime().uow.run(reader, async (ctx) =>
            publishedVacancy(
              ctx,
              doc,
              locale,
              (await ctx.siteSettings.general()).value.timeZone,
              publishedAt ? new Date(publishedAt) : ctx.clock.now()
            )
          )
        : null;
    const action = doc.presentation?.action;
    const label = action?.label[locale];
    return {
      ...header,
      header: doc.presentation?.header ?? ('standard' as const),
      action: action && label ? { label, target: action.target } : null,
      hideTitle: hidesTitle(doc.presentation?.layout, slug),
      ...(vacancy ? { vacancy: vacancyFacts(vacancy, site.tenant.name, locale) } : {}),
      ...(event
        ? {
            event: renderEvent({ ...event, registration: registration ?? undefined }, locale),
          }
        : {}),
    };
  }
  const { invoker } = runtime();
  const view = articleView(doc, locale);
  const [authors, sections] = await runtime().uow.run(reader, (ctx) =>
    Promise.all([
      publishedAuthors(ctx, doc.authorIds, !!view?.portraits),
      publicSections(ctx, doc, locale),
    ])
  );
  const { timeZone } = (await invoker.run(useCases.getSiteGeneral, reader, {})).value;
  const meta = renderMeta(
    {
      publishedAt: publishedAt ?? new Date().toISOString(),
      authors: authors.map((a) => a.name),
      // A link only above the wide heading, where the name is drawn as one.
      sections: sections.map(({ slug, name }) => ({
        name,
        ...(view?.header === 'wide'
          ? { href: sitePath(site, sectionPath(slug, locale, site.tenant.defaultLocale)) }
          : {}),
      })),
    },
    locale,
    timeZone
  );
  return {
    ...header,
    header: view?.header ?? doc.presentation?.header ?? ('standard' as const),
    ...(view ? { view, authors } : {}),
    meta,
  };
}

/**
 * The preview's words for campaign cards and campaign forms, in the operator's language (ADR 033
 * rules 2 and 4): that a card is a live reference, per reason why one shows nothing, and per
 * reason or phase why the public page shows no form where the preview does. The resolver's
 * `diagnose` gives the reason; the public page never has it.
 */
export function campaignNotes(admin: string): {
  live: string;
  reasons: Record<string, string>;
  form: Record<string, string>;
  podcast: string;
} {
  const t = ui(admin);
  return {
    live: t('admin.block.campaign.live'),
    podcast: t('admin.block.podcast.reason.off'),
    reasons: Object.fromEntries(
      CampaignCardReason.options.map((r) => [r, t(`admin.block.campaign.reason.${r}`)])
    ),
    form: Object.fromEntries(
      ([...CampaignCardReason.options, 'upcoming', 'closed', 'registration'] as const).map((r) => [
        r,
        t(`admin.block.campaign.form.${r}`),
      ])
    ),
  };
}
