// A supporter's own podcast feed and the files only it names (ADR 048), as functions over the ports:
//
//   /_podcast/personal/<key>/feed.xml
//   /_podcast/personal/<key>/episode.mp3|transcript.vtt|chapters.json
//
// The key is the whole credential, because a podcast app has no sign-in. Core decides on every
// request, a HEAD, a range and a conditional one alike, what the key opens now (`personalPodcast`,
// `personalPodcastFile`); only then is there a validator to compare or a byte to send. A public
// episode in the feed keeps its public address. An answer is `private, no-cache`, so the app may
// keep its copy and has to ask, and every refusal is the same `private, no-store` 404.
//
// The files may be loaded from other origins, as the public ones are: a podcast app in a browser
// plays them, and no cookie counts here.
//
// Nothing here may log or return the key: the access line has the route's name, not the path.
import { createHash } from 'node:crypto';
import { PODCAST_FILES, personalPodcast, personalPodcastFile, type TenantRef } from '@mycel/core';
import { ifNoneMatch } from '@mycel/api/conditional';
import { personalPodcastPath } from '../../../public/podcast-path.js';
import { PRIVATE_REVALIDATE } from '../../http/http-cache.js';
import { podcastXml } from './feed.js';
import { TYPES, missing, send, visitor, type PodcastFileDeps } from './files.js';

export interface PersonalSite {
  /** The site's tenant with its access (`siteTenant(site)`). */
  tenant: Exclude<TenantRef, string>;
  name: string;
  defaultLocale: string;
  /** Paths as addresses on the site's primary hostname (`siteUrls`). */
  absolute: (path: string) => string;
}

async function feedResponse(
  deps: PodcastFileDeps,
  site: PersonalSite,
  key: string,
  request: Request
): Promise<Response> {
  const found = await deps.uow.run(visitor(site.tenant), (ctx) => personalPodcast(ctx, key));
  if (!found) return missing('personal');
  const { slug, locale, feed, fileKeys } = found;
  const body = podcastXml(feed, {
    slug,
    locale,
    defaultLocale: site.defaultLocale,
    siteName: site.name,
    absolute: site.absolute,
    personal: {
      file(itemId, name) {
        const own = fileKeys.get(itemId);
        return own ? personalPodcastPath(own, name) : null;
      },
    },
  });
  const headers = {
    'content-type': 'application/rss+xml; charset=utf-8',
    'cache-control': PRIVATE_REVALIDATE,
    etag: `"${createHash('sha256').update(body).digest('base64url')}"`,
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
    'x-robots-tag': 'noindex',
  };
  if (ifNoneMatch(request.headers.get('if-none-match'), headers.etag))
    return new Response(null, { status: 304, headers });
  return new Response(request.method === 'HEAD' ? null : body, { headers });
}

export async function servePersonalPodcast(
  deps: PodcastFileDeps,
  site: PersonalSite,
  params: { key: string; file: string },
  request: Request
): Promise<Response> {
  const { key } = params;
  let response;
  if (params.file === 'feed.xml') response = await feedResponse(deps, site, key, request);
  else {
    const name = PODCAST_FILES.find((known) => known === params.file);
    if (!name) return missing('personal');
    const file = await deps.uow.run(visitor(site.tenant), (ctx) =>
      personalPodcastFile(ctx, key, name)
    );
    const sound = name === 'episode.mp3';
    response = await send(deps, file, TYPES[name], request, site.tenant.id, sound, 'personal');
  }
  response.headers.set('cross-origin-resource-policy', 'cross-origin');
  return response;
}
