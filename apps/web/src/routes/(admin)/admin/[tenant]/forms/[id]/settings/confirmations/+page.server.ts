// Confirmations use the public placement decision, even for operators who can read drafts.

import { load as loadForm, actions as shared } from '../../+page.server.js';
import { confirmationPath, readConfirmation } from '#lib/server/public/forms/confirmation.js';
import { adminSiteUrls } from '#lib/server/site.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
  const data = await loadForm(event);
  const { tenant } = await event.parent();
  const principal = event.locals.principal!;
  const visitor = {
    id: principal.tenantId,
    status: principal.tenantStatus,
    entitlements: principal.entitlements,
  };
  const siteUrl = await adminSiteUrls(principal, tenant.slug);
  const confirmations = await Promise.all(
    tenant.locales.map(async (locale) => {
      const { status } = await readConfirmation(visitor, data.definition.form.id, locale);
      return {
        locale,
        status,
        href:
          status === 'active'
            ? siteUrl(confirmationPath(data.definition.form.id, locale, tenant.defaultLocale))
            : null,
      };
    })
  );
  return { ...data, confirmations };
};

export const actions = { settings: shared.settings };
