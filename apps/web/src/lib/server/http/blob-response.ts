// A file of the BlobStore as an HTTP answer that never holds the whole file (ADR 040 rule 4): the
// size comes from `head`, the body from `getStream`, and a player's `Range` reads only that range.
// The caller has checked access and the preconditions first; this knows nothing of either.
//
// The store is opened when the first byte is asked for, not when the answer is made. SvelteKit
// turns an answer into a 304 or a bodiless HEAD without cancelling the body it drops, and an
// opened file or bucket connection would then stay open. Rejected: opening first, so that a
// store that fails in between is a 500: `head` has just answered, and what fails after that ends
// the connection short of its Content-Length, which no client takes for the whole file.

import { Readable } from 'node:stream';
import type { BlobStore, Logger } from '@mycel/core';

/**
 * What `open` gives, pulled one chunk at a time and closed as soon as the client leaves. `sent`
 * hears once how many bytes were handed over, also when the client left halfway or the store
 * failed: a download that stops at a third counts for a third.
 */
export function streamOf(
  open: () => Promise<AsyncIterable<Uint8Array>>,
  sent?: (bytes: number) => void
): ReadableStream<Uint8Array> {
  let source: AsyncIterable<Uint8Array> | undefined;
  let iterator: AsyncIterator<Uint8Array> | undefined;
  let left = false;
  let bytes = 0;
  let told = false;
  const tell = () => {
    if (told) return;
    told = true;
    if (bytes > 0) sent?.(bytes);
  };
  const close = async () => {
    // A generator's `return` waits for the read under way, which a silent store never ends.
    if (source instanceof Readable) source.destroy();
    else await iterator?.return?.();
  };
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        try {
          if (!iterator) {
            source = await open();
            iterator = source[Symbol.asyncIterator]();
            if (left) return close();
          }
          const { value, done } = await iterator.next();
          if (left) return;
          if (done) {
            tell();
            controller.close();
          } else {
            bytes += value.byteLength;
            controller.enqueue(value);
          }
        } catch (e) {
          tell();
          throw e;
        }
      },
      async cancel() {
        left = true;
        tell();
        await close();
      },
    },
    { highWaterMark: 0 }
  );
}

/**
 * One byte range of a file of `size` bytes, as RFC 9110 reads it: `null` for a header to ignore
 * (several ranges, or nothing readable, which gets the whole file), `unsatisfiable` for a range
 * outside it. Rejected: multipart answers, which no audio element asks for.
 */
function byteRange(
  header: string,
  size: number
): { start: number; end: number } | 'unsatisfiable' | null {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!m || (!m[1] && !m[2])) return null;
  if (!m[1]) {
    const last = Number(m[2]);
    return last === 0 || size === 0
      ? 'unsatisfiable'
      : { start: Math.max(0, size - last), end: size - 1 };
  }
  const start = Number(m[1]);
  const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (m[2] && Number(m[2]) < start) return null;
  return start >= size ? 'unsatisfiable' : { start, end };
}

/** What the request asked of the bytes; a route passes the request's own values. */
export interface AskedBytes {
  method: string;
  range: string | null;
  ifRange: string | null;
}

/** 200, 206 or 416 with `headers`; null when the store has no such file. */
export async function blobResponse(
  deps: { blobs: Pick<BlobStore, 'head' | 'getStream'>; log?: Logger },
  key: string,
  headers: Record<string, string> & { etag: string },
  /** Null for a file that is always sent whole. */
  asked: AskedBytes | null,
  /** Hears the bytes of the body once it ended; a HEAD, a 304 and a 416 send none. */
  sent?: (bytes: number) => void
): Promise<Response | null> {
  const found = await deps.blobs.head(key);
  if (!found) return null;
  const { size } = found;
  const ranged: Record<string, string> = asked
    ? { ...headers, 'accept-ranges': 'bytes' }
    : { ...headers };
  // RFC 9110 § 14.2: a range means something for GET alone, so a HEAD tells the whole size.
  const range =
    asked?.method === 'GET' && asked.range && (!asked.ifRange || asked.ifRange === headers.etag)
      ? byteRange(asked.range, size)
      : null;
  if (range === 'unsatisfiable')
    return new Response(null, {
      status: 416,
      headers: { ...ranged, 'content-range': `bytes */${size}` },
    });
  const body =
    asked?.method === 'HEAD'
      ? null
      : streamOf(async () => {
          const stream = await deps.blobs.getStream(key, range ?? undefined);
          if (stream) return stream;
          deps.log?.error('media: gone from the store while it was sent', { key });
          throw new Error('the file is gone from the blob store');
        }, sent);
  return range
    ? new Response(body, {
        status: 206,
        headers: {
          ...ranged,
          'content-length': String(range.end - range.start + 1),
          'content-range': `bytes ${range.start}-${range.end}/${size}`,
        },
      })
    : new Response(body, { headers: { ...ranged, 'content-length': String(size) } });
}
