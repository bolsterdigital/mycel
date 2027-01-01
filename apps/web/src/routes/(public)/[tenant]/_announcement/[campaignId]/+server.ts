// What the live tally of the announcement bar asks for (ADR 045 rule 13): the count of one open
// campaign, its goal, and how long ago the latest acts in it were. `{"live":null}` where there is
// nothing to show. The address names the campaign and not the bar, so a page that stays open while
// another bar takes over keeps the count it shows.
//
// Every visitor of a site asks this, so it comes from the fifteen seconds of `publicCount` and a
// cache may keep it exactly as long: `Age` says how much of that has passed, and the ages in the
// body count from the same moment. Rejected: ages worked out per answer, which would give every
// answer another ETag, and an open connection per visitor (thousands of them on a busy day).
import { createHash } from 'node:crypto';
import { error } from '@sveltejs/kit';
import { isUuid } from '@mycel/core';
import { publicCount } from '#lib/server/public/announcement/site-bar.js';
import { requireSite } from '#lib/server/site.js';
import type { RequestHandler } from './$types';

/** Seconds until a page asks again. The answer says it, so a release can slow every open page. */
const NEXT = 45;

export const GET: RequestHandler = async ({ locals, params }) => {
  const site = requireSite(locals);
  if (!isUuid(params.campaignId)) error(404);
  const { live, readAt } = await publicCount(site, params.campaignId);
  const body = JSON.stringify({ live, next: NEXT });
  return new Response(body, {
    headers: {
      'content-type': 'application/json',
      'cache-control': 'public, max-age=15',
      age: String(Math.max(0, Math.floor((Date.now() - readAt) / 1000))),
      'x-content-type-options': 'nosniff',
      etag: `"${createHash('sha256').update(body).digest('base64url')}"`,
    },
  });
};
