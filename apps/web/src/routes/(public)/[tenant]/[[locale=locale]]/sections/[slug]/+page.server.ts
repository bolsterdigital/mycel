// An archive is the same public HTML for all visitors. Its locale and offset come from the URL.
import { Slug } from '@mycel/core';
import { localeOf } from '#lib/server/public/content-route.js';
import { loadSectionPage, SECTION_PAGE_SIZE } from '#lib/server/public/section-page.js';
import { requireSite } from '#lib/server/site.js';
import { refuse } from '#lib/server/http/refuse.js';
import { PUBLIC_CACHE } from '#lib/server/http/http-cache.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, url, setHeaders }) => {
  const site = requireSite(locals);
  const locale = localeOf(params.locale, site.tenant);
  const offsetText = url.searchParams.get('offset') ?? '0';
  if (!locale || !Slug.safeParse(params.slug).success || !/^\d{1,7}$/.test(offsetText)) refuse(404);
  const offset = Number(offsetText);
  if (offset > 100_000 || offset % SECTION_PAGE_SIZE !== 0) refuse(404);
  const { view, etag } = await loadSectionPage(site, params.slug, locale, offset);
  locals.lang = locale;
  setHeaders({ etag, 'cache-control': PUBLIC_CACHE });
  return view;
};
