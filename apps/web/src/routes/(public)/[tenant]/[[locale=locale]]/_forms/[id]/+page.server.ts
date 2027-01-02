// The page with the newsletter form of the site's paywall on its own (ADR 050 rule 8): where the
// message leads without JavaScript or with a longer form, and where the wall on a closed article
// and a membership that cannot be bought yet offer the newsletter. Only the form that setting
// names has this page. It is an ordinary form block that posts here, as a section's is
// (`forms/follow-form.ts`), and leads back to the article at `?from=`.
// Rejected: finding a page of the site that holds the form, which a new site does not have yet.

import { anonymousPrincipal, isUuid } from '@mycel/core';
import { runtimeSource } from '#lib/blocks/resolve.js';
import { localeOf, plainSitePath } from '#lib/server/public/content-route.js';
import { followForm, followPost, followVisit } from '#lib/server/public/forms/follow-form.js';
import {
  hasSoftPaywall,
  newsletterPath,
  recordKey,
  siteNewsletter,
} from '#lib/server/public/paywall/offers.js';
import { READER_PATH } from '#lib/server/public/reader.js';
import { siteGeneral } from '#lib/server/public/theme.js';
import { refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import { requireSite, sitePath, siteTenant } from '#lib/server/site.js';
import { ui } from '../../../../../../i18n/index.js';
import type { Actions, PageServerLoad } from './$types';

async function target(locals: App.Locals, params: { locale?: string; id: string }) {
  const site = requireSite(locals);
  const locale = localeOf(params.locale, site.tenant);
  if (!locale || !isUuid(params.id)) refuse(404);
  const form = await siteNewsletter(site);
  if (form?.id !== params.id) refuse(404);
  return { site, locale, here: newsletterPath(form.id, locale, site.tenant.defaultLocale) };
}

export const load: PageServerLoad = async (event) => {
  const { locals, params, url } = event;
  const { site, locale } = await target(locals, params);
  locals.lang = locale;
  const t = ui(locale);
  const title = t('paywall.newsletter');
  const { invoker, uow } = runtime();
  const source = runtimeSource({
    siteName: site.tenant.name,
    invoker,
    uow,
    reader: anonymousPrincipal(siteTenant(site), ['content:read', 'forms:read', 'media:read']),
    defaultLocale: site.tenant.defaultLocale,
  });
  const { timeZone } = await siteGeneral(site);
  const follow = await followForm(
    source,
    { title, follow: { formId: params.id } },
    { site, locale, timeZone }
  );
  if (!follow) refuse(404);
  const from = plainSitePath(url.searchParams.get('from'));
  const visit = followVisit(site, event, { view: { follow, announcement: null }, etag: null });
  event.setHeaders(visit.followed ? {} : { 'x-robots-tag': 'noindex' });
  return {
    ...visit,
    title: visit.followed ? t('thanks.signup.title') : title,
    body: t(visit.followed ? 'thanks.signup.body' : 'paywall.signup.body'),
    back:
      from && from !== READER_PATH ? { href: sitePath(site, from), label: t('reader.from') } : null,
    // This browser signed up, which its record says from now on (rule 6).
    mark: visit.followed && (await hasSoftPaywall(site)) ? recordKey(site) : null,
  };
};

export const actions: Actions = {
  default: async (event) => {
    const { site, locale, here } = await target(event.locals, event.params);
    const from = plainSitePath(event.url.searchParams.get('from'));
    const keep = from ? `&${new URLSearchParams({ from })}` : '';
    return followPost(site, locale, here, event, keep);
  },
};
