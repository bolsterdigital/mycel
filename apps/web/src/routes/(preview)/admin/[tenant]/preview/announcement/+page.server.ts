// The announcement bar that the fields in the address make, in one locale and in the site's own
// theme: what the bar's form frames above its fields (`BarPreview.svelte`). Nothing is stored, so
// it also shows a bar that is still being written. A document of its own for the reason in
// preview/form/[id]: the admin and a site set the same custom properties.
// With the bar come the sentences the form shows beside its fields, in the admin's language: one
// read answers both, and the form's script moves them.
import { isUuid, useCases } from '@mycel/core';
import { loaded } from '#lib/server/admin/admin-actions.js';
import { adminTimeZone, requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { askBar, readBar } from '#lib/server/announcements/admin.js';
import {
  PREVIEW_HEADERS,
  previewBase,
  previewSite,
  previewTheme,
} from '#lib/server/content/preview.js';
import { refuse } from '#lib/server/http/refuse.js';
import { renderedBar } from '#lib/server/public/announcement/site-bar.js';
import { siteTheme } from '#lib/server/public/theme.js';
import { runtime } from '#lib/server/runtime.js';
import { langOf } from '../../../../../../i18n/index.js';
import type { PageServerLoad } from './$types';

export const csr = false;

export const load: PageServerLoad = async ({ locals, url, params, setHeaders }) => {
  setHeaders(PREVIEW_HEADERS);
  const { tenant, principal } = await requireTenantPrincipal(locals, url, params.tenant);
  const asked = (name: string) => url.searchParams.get(name);
  const locale = asked('locale') ?? tenant.defaultLocale;
  const announcementId = asked('id');
  if (!tenant.locales.includes(locale) || (announcementId && !isUuid(announcementId))) refuse(404);
  const current = announcementId
    ? await loaded(
        runtime().invoker.run(useCases.getAnnouncement, principal, { announcementId, locale })
      )
    : null;
  const admin = langOf(locals);
  const { zone } = await adminTimeZone(locals);
  const { announcement, facts } = await loaded(
    askBar(principal, { values: readBar(asked), current, locale }, { lang: admin, zone })
  );
  const site = await previewSite(tenant);
  locals.lang = locale;
  return {
    admin,
    locale,
    facts,
    bar: announcement && (await renderedBar(site, announcement, locale)),
    theme: previewTheme(await siteTheme(site), previewBase(tenant.slug)),
  };
};
