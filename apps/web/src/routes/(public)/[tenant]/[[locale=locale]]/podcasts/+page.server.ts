// All podcasts that are on, the same HTML for every visitor (lib/server/public/podcast/page.ts).
import { localeOf } from '#lib/server/public/content-route.js';
import { loadPodcastsPage } from '#lib/server/public/podcast/page.js';
import { PUBLIC_CACHE } from '#lib/server/http/http-cache.js';
import { refuse } from '#lib/server/http/refuse.js';
import { requireSite } from '#lib/server/site.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, params, url, request, setHeaders }) => {
  const site = requireSite(locals);
  const locale = localeOf(params.locale, site.tenant);
  if (!locale) refuse(404);
  const visit = { referrer: request.headers.get('referer'), url };
  const { view, etag } = await loadPodcastsPage(site, locale, visit);
  locals.lang = locale;
  setHeaders({ etag, 'cache-control': PUBLIC_CACHE });
  return view;
};
