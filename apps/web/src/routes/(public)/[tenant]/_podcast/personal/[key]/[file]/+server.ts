// A supporter's own podcast feed and its files; the rules are in
// lib/server/public/podcast/personal.ts. HEAD comes here too.
import { servePersonalPodcast } from '#lib/server/public/podcast/personal.js';
import { runtime } from '#lib/server/runtime.js';
import { requireSite, siteTenant, siteUrls } from '#lib/server/site.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, locals, request }) => {
  const site = requireSite(locals);
  const { name, defaultLocale } = site.tenant;
  return servePersonalPodcast(
    runtime(),
    { tenant: siteTenant(site), name, defaultLocale, absolute: await siteUrls(site) },
    params,
    request
  );
};
