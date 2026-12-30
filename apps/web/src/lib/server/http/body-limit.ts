// Count actual bytes before a route parses a body. Content-Length is only an early refusal:
// chunked requests have no such header, so trusting it would raise every public form's limit
// when media uploads raise adapter-node's process-wide ceiling. Buffering is bounded by the
// route's limit. Stop reading on overflow; adapter-node drains the remainder after sending 413.
// Cancelling here destroys its socket before the client can receive that response.
import { BRAND_LIMITS, EPISODE_AUDIO_PART_BYTES, MAX_UPLOAD_BYTES } from '@mycel/core';
import { REPORTS_PATH } from './security-headers.js';

export const SMALL_BODY = 512 * 1024;
/** A batch of browser reports; anyone may post here, so far less than a form. */
export const REPORTS_BODY = 64 * 1024;
/** One media file plus its multipart headers; equal to BODY_SIZE_LIMIT in docker/entrypoint.sh. */
const MEDIA_UPLOAD_BODY = MAX_UPLOAD_BYTES + 1024 * 1024;
/** One logo, the largest brand file, plus 64 KiB for multipart headers and fields. */
const BRAND_UPLOAD_BODY = BRAND_LIMITS.logo + 64 * 1024;
/** One part of an episode's file, plus the same. */
const EPISODE_PART_BODY = EPISODE_AUDIO_PART_BYTES + 64 * 1024;

export function bodyLimit(request: Request, url: URL): number {
  if (url.pathname === REPORTS_PATH) return REPORTS_BODY;
  const action = [...url.searchParams.keys()].find((key) => key.startsWith('/'));
  const multipartPost =
    request.method === 'POST' &&
    request.headers.get('content-type')?.split(';')[0]?.trim() === 'multipart/form-data';
  if (!multipartPost) return SMALL_BODY;
  if (/^\/admin\/[^/]+\/media\/?$/.test(url.pathname) && action === '/upload')
    return MEDIA_UPLOAD_BODY;
  // The media picker's upload (brief media-picker): one file per request, the same ceiling.
  if (/^\/admin\/[^/]+\/media\/upload\/?$/.test(url.pathname) && action === undefined)
    return MEDIA_UPLOAD_BODY;
  if (/^\/admin\/[^/]+\/podcasts\/audio\/?$/.test(url.pathname) && action === undefined)
    return EPISODE_PART_BODY;
  // One brand file per native form. File-specific validation stays in the action/core.
  if (/^\/admin\/[^/]+\/site\/?$/.test(url.pathname) && action === '/brand')
    return BRAND_UPLOAD_BODY;
  return SMALL_BODY;
}

/** Return a replayable request, or null for 413, including bodies without Content-Length. */
export async function boundedBody(request: Request, limit: number): Promise<Request | null> {
  if (Number(request.headers.get('content-length')) > limit) {
    return null;
  }
  if (!request.body) return request;
  const bytes = await boundedBytes(request.body, limit);
  return bytes && new Request(request, { body: bytes });
}

/** Read no more than the given limit. The caller owns cleanup of the underlying stream. */
export async function boundedBytes(body: ReadableStream<Uint8Array>, limit: number) {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}
