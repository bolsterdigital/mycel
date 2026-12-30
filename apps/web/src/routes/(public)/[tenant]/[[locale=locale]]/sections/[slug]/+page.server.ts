// An archive is the same public HTML for all visitors. Its locale and offset come from the URL.
// A section that can be followed by mail shows its signup form, which posts here
// (`lib/server/public/forms/follow-form.ts`).
import { Slug } from '@mycel/core';
import { localeOf } from '#lib/server/public/content-route.js';
import { followPost, followVisit } from '#lib/server/public/forms/follow-form.js';
import { pageOffset } from '#lib/server/public/archive/page-offset.js';
import { loadSectionPage, SECTION_PAGE_SIZE } from '#lib/server/public/section-page.js';
import { sectionPath } from '#lib/public/section-path.js';
import { requireSite } from '#lib/server/site.js';
import { refuse } from '#lib/server/http/refuse.js';
import type { Actions, PageServerLoad } from './$types';

function target(locals: App.Locals, params: { locale?: string; slug: string }) {
  const site = requireSite(locals);
  const locale = localeOf(params.locale, site.tenant);
  if (!locale || !Slug.safeParse(params.slug).success) refuse(404);
  return { site, locale };
}

export const load: PageServerLoad = async (event) => {
  const { locals, params, url, request } = event;
  const { site, locale } = target(locals, params);
  const offset = pageOffset(url, SECTION_PAGE_SIZE);
  const visit = { referrer: request.headers.get('referer'), url };
  const page = await loadSectionPage(site, params.slug, locale, offset, visit);
  locals.lang = locale;
  return followVisit(site, event, page);
};

export const actions: Actions = {
  default: async (event) => {
    const { site, locale } = target(event.locals, event.params);
    const here = sectionPath(event.params.slug, locale, site.tenant.defaultLocale);
    return followPost(site, locale, here, event);
  },
};
