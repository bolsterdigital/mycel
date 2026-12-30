// A podcast's page is the same public HTML for all visitors; its locale and offset come from the URL.
// The rules are in lib/server/public/podcast/page.ts.
import { Slug } from '@mycel/core';
import { localeOf } from '#lib/server/public/content-route.js';
import { loadPodcastPage, PODCAST_PAGE_SIZE } from '#lib/server/public/podcast/page.js';
import { pageOffset } from '#lib/server/public/archive/page-offset.js';
import { PUBLIC_CACHE } from '#lib/server/http/http-cache.js';
import { refuse } from '#lib/server/http/refuse.js';
import { requireSite } from '#lib/server/site.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, url, request, setHeaders }) => {
  const site = requireSite(locals);
  const locale = localeOf(params.locale, site.tenant);
  if (!locale || !Slug.safeParse(params.slug).success) refuse(404);
  const offset = pageOffset(url, PODCAST_PAGE_SIZE);
  const visit = { referrer: request.headers.get('referer'), url };
  const { view, etag } = await loadPodcastPage(site, params.slug, locale, offset, visit);
  locals.lang = locale;
  setHeaders({ etag, 'cache-control': PUBLIC_CACHE });
  return view;
};
