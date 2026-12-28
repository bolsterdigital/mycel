// A section's podcast feed; the rules are in lib/server/public/podcast/feed.ts.
import { Slug } from '@mycel/core';
import { refuse } from '#lib/server/http/refuse.js';
import { podcastResponse } from '#lib/server/public/podcast/feed.js';
import { requireSite } from '#lib/server/site.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params }) => {
  if (!Slug.safeParse(params.slug).success) refuse(404);
  return podcastResponse(requireSite(locals), params.locale, params.slug);
};
