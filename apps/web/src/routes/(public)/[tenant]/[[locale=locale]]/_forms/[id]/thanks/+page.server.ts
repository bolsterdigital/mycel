// A repeatable read of the current definition, available only while it has a public placement.
// Submissions and delivery state play no part in serving this address.

import { contentPath, isUuid, pick } from '@mycel/core';
import { confirmationBack, readConfirmation } from '#lib/server/public/forms/confirmation.js';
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
  return {
    title: t('thanks.heading'),
    message: pick(confirmation.form.thankYou, locale, fallback) ?? '',
    back: {
      href: sitePath(site, contentPath(confirmation.placement, locale, fallback)),
      label: t('thanks.back'),
    },
  };
};
