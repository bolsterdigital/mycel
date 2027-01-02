// A repeatable read of the current definition, available only while it has a public placement.
// Submissions and delivery state play no part in serving this address. After a signup the page asks
// for the one thing left to do, opening the mail (double opt-in), and leads back to what was read.

import { contentPath, isUuid, pick, t as core } from '@mycel/core';
import { confirmationBack, readConfirmation } from '#lib/server/public/forms/confirmation.js';
import { newsletterLinks } from '#lib/server/public/archive/newsletter.js';
import { hasSoftPaywall, recordKey, siteNewsletter } from '#lib/server/public/paywall/offers.js';
import { localeOf } from '#lib/server/public/content-route.js';
import { NO_STORE } from '#lib/server/http/http-cache.js';
import { refuse } from '#lib/server/http/refuse.js';
import { requireSite, sitePath, siteTenant } from '#lib/server/site.js';
import { ui } from '../../../../../../../i18n/index.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, url, setHeaders }) => {
  setHeaders({ 'cache-control': NO_STORE, 'x-robots-tag': 'noindex' });
  const site = requireSite(locals);
  const locale = localeOf(params.locale, site.tenant);
  if (!locale || !isUuid(params.id)) refuse(404);
  locals.lang = locale;
  const fallback = site.tenant.defaultLocale;
  const preferred = confirmationBack(url.searchParams.get('back'), locale, fallback);
  const confirmation = await readConfirmation(siteTenant(site), params.id, locale, preferred);
  if (confirmation.status !== 'active') refuse(404);
  const t = ui(locale);
  const { form, placement } = confirmation;
  const thanks = pick(form.thankYou, locale, fallback) ?? '';
  const back = sitePath(site, contentPath(placement, locale, fallback));
  if (form.kind !== 'signup')
    return {
      title: t('thanks.heading'),
      lines: [thanks],
      links: [{ href: back, label: t('thanks.back') }],
      mark: null,
    };
  const { all } = await newsletterLinks(site, form.list, locale);
  const newsletter = (await siteNewsletter(site))?.id === form.id && (await hasSoftPaywall(site));
  const edition = placement.type === 'article' && 'archiveSlugs' in placement;
  return {
    title: t('thanks.signup.title'),
    // The text a new form starts with says the same as ours; an editor's own words stay.
    lines: [
      t('thanks.signup.body'),
      thanks === core(locale, 'forms.default.signupThanks') ? '' : thanks,
    ],
    links: [
      { href: back, label: t(edition ? 'thanks.backToEdition' : 'thanks.back') },
      ...(all && all.href !== back ? [all] : []),
    ],
    // This browser signed up for the newsletter of the site's paywall message (ADR 050 rule 6).
    mark: newsletter ? recordKey(site) : null,
  };
};
