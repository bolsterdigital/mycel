// A list's archive feed uses the same published edition filter as its overview.
import { Slug } from '@mycel/core';
import { refuse } from '#lib/server/http/refuse.js';
import { feedResponse } from '#lib/server/public/text/feed.js';
import { requireSite } from '#lib/server/site.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params }) => {
  if (!Slug.safeParse(params.archive).success) refuse(404);
  return feedResponse(
    requireSite(locals),
    params.locale,
    params.format === 'xml' ? 'rss' : 'atom',
    { archive: params.archive },
    `/${params.archive}`
  );
};
