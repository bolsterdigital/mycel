// The files a podcast feed names, as a function over the ports so it is testable without a server:
//
//   /_podcast/<article>/<locale>/episode.mp3|transcript.vtt|chapters.json
//   /_podcast/cover/<section>/<fingerprint>.jpg
//
// The core decides on every request, a HEAD, a range and a conditional one alike, whether the feed
// would name the file now (`podcastFile`, `podcastCoverFile`). Only then is there an ETag to
// compare or a byte to send, so an address or a validator somebody kept gets a 404 with `no-store`
// after a withdrawal, never a 304. Answers ask to be revalidated for the same reason.
//
// The transcript and the chapters are readable from other origins: a podcast app in a browser
// fetches them with script, and they are public documents that depend on no cookie.
//
// Rejected: a redirect to the bucket or the provider (an address the site cannot close), and a
// year of caching as `/media` has (that file has no publication that can end).

import { createHash } from 'node:crypto';
import {
  PODCAST_FILES,
  Slug,
  anonymousPrincipal,
  isUuid,
  podcastCoverFile,
  podcastFile,
  type BlobStore,
  type Logger,
  type PodcastFile,
  type TenantRef,
  type UnitOfWork,
} from '@mycel/core';
import { ifNoneMatch } from '@mycel/api/conditional';
import type { TrafficCounter } from '@mycel/api/compose';
import { blobResponse } from '../../http/blob-response.js';
import { NO_STORE, REVALIDATE } from '../../http/http-cache.js';

export interface PodcastFileDeps {
  uow: UnitOfWork;
  blobs: BlobStore;
  log?: Logger;
  /** Counts the sound a site sent (`Runtime.traffic`). */
  traffic?: TrafficCounter;
}

const TYPES = {
  'episode.mp3': 'audio/mpeg',
  'transcript.vtt': 'text/vtt; charset=utf-8',
  'chapters.json': 'application/json+chapters; charset=utf-8',
} as const;

const missing = () =>
  new Response(null, {
    status: 404,
    headers: { 'cache-control': NO_STORE, 'x-content-type-options': 'nosniff' },
  });

async function send(
  deps: PodcastFileDeps,
  file: PodcastFile | null,
  type: string,
  request: Request,
  /** Set for an episode: the site whose month the bytes of its sound count in. */
  countFor?: string
): Promise<Response> {
  if (!file) return missing();
  const version =
    file.kind === 'blob'
      ? file.version
      : createHash('sha256').update(file.body).digest('base64url');
  const headers = {
    'content-type': type,
    etag: `"${version}"`,
    'cache-control': REVALIDATE,
    'x-content-type-options': 'nosniff',
    'x-robots-tag': 'noindex',
    ...(file.kind === 'text' ? { 'access-control-allow-origin': '*' } : {}),
  };
  if (ifNoneMatch(request.headers.get('if-none-match'), headers.etag))
    return new Response(null, { status: 304, headers });
  if (file.kind === 'text') {
    const body = new TextEncoder().encode(file.body);
    return new Response(request.method === 'HEAD' ? null : body, {
      headers: { ...headers, 'content-length': String(body.length) },
    });
  }
  const response = await blobResponse(
    deps,
    file.key,
    headers,
    {
      method: request.method,
      range: request.headers.get('range'),
      ifRange: request.headers.get('if-range'),
    },
    countFor ? (bytes) => deps.traffic?.count(countFor, bytes) : undefined
  );
  if (response) return response;
  deps.log?.error('podcast: a file the feed names is not in the store', { key: file.key });
  return missing();
}

const visitor = (tenant: Exclude<TenantRef, string>) =>
  anonymousPrincipal(tenant, ['content:read']);

export async function serveEpisodeFile(
  deps: PodcastFileDeps,
  /** The visited site's tenant with its access (`siteTenant(site)`). */
  tenant: Exclude<TenantRef, string>,
  params: { itemId: string; locale: string; file: string },
  request: Request
): Promise<Response> {
  const name = PODCAST_FILES.find((known) => known === params.file);
  if (!name || !isUuid(params.itemId)) return missing();
  const { itemId, locale } = params;
  const file = await deps.uow.run(visitor(tenant), (ctx) =>
    podcastFile(ctx, { itemId, locale, file: name })
  );
  return send(deps, file, TYPES[name], request, name === 'episode.mp3' ? tenant.id : undefined);
}

export async function servePodcastCover(
  deps: PodcastFileDeps,
  tenant: Exclude<TenantRef, string>,
  params: { section: string; file: string },
  request: Request
): Promise<Response> {
  const fingerprint = /^([0-9a-f]{24})\.jpg$/.exec(params.file)?.[1];
  if (!fingerprint || !Slug.safeParse(params.section).success) return missing();
  const { section } = params;
  const file = await deps.uow.run(visitor(tenant), (ctx) =>
    podcastCoverFile(ctx, { section, fingerprint })
  );
  return send(deps, file, 'image/jpeg', request);
}
