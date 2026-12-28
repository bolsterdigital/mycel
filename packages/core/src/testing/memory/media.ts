// The media ports in memory: a shared blob bucket, a codec-free image processor and the
// tenant's media rows with their usages.

import { checkChart } from '@mycel/chart/check';
import { compareMedia, mediaMissingAlt, type MediaFilter } from '../../media/listing.js';
import type { MediaRecord } from '../../media/model.js';
import {
  SHARE_CARD_HEIGHT,
  SHARE_CARD_WIDTH,
  type BlobStore,
  type ByteRange,
  type ImageProbe,
  type ImageProcessor,
  type MediaRepository,
  type OpenedImage,
} from '../../media/ports.js';
import type { BrandProcessor } from '../../theme/ports.js';
import type { Clock } from '../../ports.js';
import { FakeClock } from './fakes.js';
import type { StoredMedia, TenantStore } from './store.js';

/**
 * A `BrandProcessor` that accepts any logo as a 1x1 WebP and returns it unchanged as an icon:
 * the core's rules need the shape, real conversion is `@mycel/media-sharp`'s contract test.
 */
export const memoryBrandProcessor: BrandProcessor = {
  logo: async (bytes) => ({
    bytes,
    contentType: 'image/webp' as const,
    width: 1,
    height: 1,
    licence: null,
  }),
  font: async () => {},
  icon: async (logo) => logo,
};

/**
 * A `BlobStore` in a Map, shared by every tenant like a bucket. `modifiedAt` comes from the clock
 * so the orphan sweep's age test can be driven by `FakeClock.advance`.
 */
export class MemoryBlobStore implements BlobStore {
  readonly blobs = new Map<string, { bytes: Uint8Array; contentType: string; modifiedAt: Date }>();
  /**
   * `readFile` serves `putFile`: the core may not touch the file system, so a suite that streams
   * a file into this store hands over `node:fs/promises`' readFile itself.
   */
  constructor(
    readonly clock: Clock = new FakeClock(),
    readonly readFile?: (path: string) => Promise<Uint8Array>
  ) {}
  async put(key: string, bytes: Uint8Array, { contentType }: { contentType: string }) {
    // The contract of the real stores (packages/blob): a key never escapes the store.
    if (!key || key.startsWith('/') || key.split('/').some((p) => ['', '.', '..'].includes(p)))
      throw new Error(`invalid blob key: ${key}`);
    this.blobs.set(key, {
      bytes: new Uint8Array(bytes),
      contentType,
      modifiedAt: this.clock.now(),
    });
  }
  async putFile(key: string, path: string, options: { contentType: string }) {
    if (!this.readFile) throw new Error('MemoryBlobStore.putFile needs a readFile');
    await this.put(key, await this.readFile(path), options);
  }
  async get(key: string) {
    const b = this.blobs.get(key);
    return b ? new Uint8Array(b.bytes) : null;
  }
  async getStream(key: string, range?: ByteRange) {
    if (range && !(Number.isSafeInteger(range.end) && range.start >= 0 && range.end >= range.start))
      throw new Error(`invalid byte range: ${range.start}-${range.end}`);
    const b = this.blobs.get(key);
    if (!b) return null;
    const bytes = new Uint8Array(range ? b.bytes.slice(range.start, range.end + 1) : b.bytes);
    // In chunks, as the real stores deliver, so a consumer that assumes one chunk fails here.
    return (async function* () {
      for (let i = 0; i < bytes.length; i += 64 * 1024) yield bytes.subarray(i, i + 64 * 1024);
    })();
  }
  async head(key: string) {
    const b = this.blobs.get(key);
    return b ? { size: b.bytes.length, contentType: b.contentType } : null;
  }
  async delete(keys: readonly string[]) {
    for (const key of keys) this.blobs.delete(key);
  }
  async *list(prefix: string) {
    for (const [key, b] of [...this.blobs].sort(([a], [z]) => a.localeCompare(z)))
      if (key.startsWith(prefix)) yield { key, size: b.bytes.length, modifiedAt: b.modifiedAt };
  }
}

const sniff = (b: Uint8Array, at: number, text: string) =>
  [...text].every((c, i) => b[at + i] === c.charCodeAt(0));

/**
 * An `ImageProcessor` without a codec: `probe` recognises the five formats by their magic bytes
 * and reads the size from a PNG's IHDR or a GIF's header (anything else is 1x1); `open` scales
 * that size down to `maxEdge`, and its `render` returns the bytes unchanged with the requested
 * width (at most the opened one) and the height that keeps the ratio. Enough for the core's rules;
 * real decoding is `@mycel/media-sharp`'s contract test.
 */
export const memoryImageProcessor: ImageProcessor = {
  async probe(b) {
    const be32 = (at: number) =>
      ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;
    let found: Omit<ImageProbe, 'pages'> | null = null;
    if (b.length >= 24 && b[0] === 0x89 && sniff(b, 1, 'PNG'))
      found = { format: 'png', width: be32(16), height: be32(20) };
    else if (b.length >= 10 && sniff(b, 0, 'GIF8'))
      found = { format: 'gif', width: b[6]! | (b[7]! << 8), height: b[8]! | (b[9]! << 8) };
    else if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff)
      found = { format: 'jpeg', width: 1, height: 1 };
    else if (b.length >= 12 && sniff(b, 0, 'RIFF') && sniff(b, 8, 'WEBP'))
      found = { format: 'webp', width: 1, height: 1 };
    else if (b.length >= 12 && sniff(b, 4, 'ftypavif'))
      found = { format: 'avif', width: 1, height: 1 };
    // A GIF header does not say how many frames follow; a test that needs frames stubs `probe`.
    return found && found.width > 0 && found.height > 0 ? { ...found, pages: 1 } : null;
  },
  async open(bytes, { maxEdge }) {
    const found = (await memoryImageProcessor.probe(bytes)) ?? { width: 1, height: 1 };
    const scale = Math.min(1, maxEdge / Math.max(found.width, found.height));
    const [w, h] = [found.width, found.height].map((n) => Math.max(1, Math.round(n * scale)));
    return opened(bytes, w!, h!);
  },
  /** A fixed PNG signature plus the drawing as JSON: a test reads back what was drawn. */
  async shareCard(card) {
    const { photo, logo, ...rest } = card;
    const drawn = { ...rest, photo: photo ? photo.bytes.length : null, logo: logo?.length ?? null };
    return new Uint8Array([
      0x89,
      ...new TextEncoder().encode('PNG'),
      ...new TextEncoder().encode(JSON.stringify(drawn)),
    ]);
  },
  /** The same, for a podcast's cover. */
  async squareCover({ bytes, ...rest }) {
    const drawn = { ...rest, bytes: bytes.length };
    return new Uint8Array([0xff, 0xd8, 0xff, ...new TextEncoder().encode(JSON.stringify(drawn))]);
  },
  /**
   * The same, for a chart. It refuses what the real adapter refuses; `alt` is the title and the
   * source, without the sentence about the chart, which only the drawing core can word.
   */
  async chartImage({ logo, ...rest }) {
    const [issue] = checkChart(rest.spec);
    if (issue) throw new Error(issue.sentence);
    return {
      bytes: new Uint8Array([
        0x89,
        ...new TextEncoder().encode('PNG'),
        ...new TextEncoder().encode(JSON.stringify({ ...rest, logo: logo?.background ?? null })),
      ]),
      width: SHARE_CARD_WIDTH,
      // A mail's chart is as high as it needs; any height but the card's will do.
      height: rest.format === 'og' ? SHARE_CARD_HEIGHT : 800,
      alt: `${rest.spec.title}. ${rest.spec.source}`,
    };
  },
};

/** An opened image in memory: renders keep the bytes and scale the size, never up. */
export function opened(bytes: Uint8Array, width: number, height: number): OpenedImage {
  return {
    width,
    height,
    async render({ width: wanted }) {
      const w = Math.min(wanted, width);
      return {
        bytes: new Uint8Array(bytes),
        width: w,
        height: Math.max(1, Math.round((w * height) / width)),
      };
    },
  };
}

/** `ctx.media`; `lock` is the tenant's media lock of the current run (TODO #8b2). */
export function memoryMedia(s: TenantStore, lock: () => Promise<void>): MediaRepository {
  const usageCount = (id: string) =>
    [...s.mediaUsages.values()].filter((u) => u.mediaId === id).length;
  const mediaRecord = (m: StoredMedia): MediaRecord => ({
    ...structuredClone(m),
    usageCount: usageCount(m.id),
  });
  const matching = ({ kind, q, unused, missingAlt }: MediaFilter) => {
    const needle = q?.toLowerCase();
    const found = (m: StoredMedia) =>
      !needle ||
      [m.filename, ...Object.values(m.caption)].some((t) => t.toLowerCase().includes(needle));
    // An item in the trash flags nothing (ADR 030 rule 2), as `LACKING_ALT` in @mycel/db.
    const lacking = new Set(
      missingAlt === undefined
        ? []
        : [...s.items.values()]
            .filter((i) => !s.trashedItems.has(i.id))
            .flatMap((i) => mediaMissingAlt(s.revisions.get(i.latestRevisionId)!.document))
    );
    return [...s.media.values()].filter(
      (m) =>
        !m.deletedAt &&
        (!kind || m.kind === kind) &&
        found(m) &&
        (unused === undefined || (usageCount(m.id) === 0) === unused) &&
        (missingAlt === undefined || lacking.has(m.id) === missingAlt)
    );
  };
  return {
    lock,
    get: async (id) => {
      const m = s.media.get(id);
      return m ? mediaRecord(m) : null;
    },
    async list({
      order = { by: 'created', direction: 'desc' },
      cursor,
      offset = 0,
      limit,
      ...filter
    }) {
      const all = matching(filter).map(mediaRecord).sort(compareMedia(order));
      const from = (cursor ? all.findIndex((m) => m.id === cursor) + 1 : 0) + offset;
      return all.slice(from, from + limit);
    },
    count: async (filter) => matching(filter).length,
    async insert(m) {
      s.media.set(m.id, { ...structuredClone(m), deletedAt: null });
    },
    async update(id, patch, at) {
      const m = s.media.get(id);
      if (!m || m.deletedAt) return false;
      Object.assign(m, structuredClone(patch), { updatedAt: new Date(at) });
      return true;
    },
    async softDelete(id, at) {
      const m = s.media.get(id);
      if (!m || m.deletedAt) return false;
      m.deletedAt = new Date(at);
      return true;
    },
    async restore(id, at) {
      const m = s.media.get(id);
      if (!m?.deletedAt) return false;
      m.deletedAt = null;
      m.updatedAt = new Date(at);
      return true;
    },
    listTrash: async ({ since, offset = 0, limit }) =>
      [...s.media.values()]
        .filter((m) => m.deletedAt && m.deletedAt > since)
        .sort((a, b) => b.deletedAt!.getTime() - a.deletedAt!.getTime() || (a.id < b.id ? 1 : -1))
        .slice(offset, offset + limit)
        .map(mediaRecord),
    countTrash: async (since) =>
      [...s.media.values()].filter((m) => m.deletedAt && m.deletedAt > since).length,
    expiredTrash: async (before, limit) =>
      [...s.media.values()]
        .filter((m) => m.deletedAt && m.deletedAt <= before)
        .slice(0, limit)
        .map(mediaRecord),
    async hardDelete(id) {
      const m = s.media.get(id);
      if (!m?.deletedAt) return false;
      for (const [k, u] of s.mediaUsages) if (u.mediaId === id) s.mediaUsages.delete(k);
      return s.media.delete(id);
    },
    async replaceUsages(ref, usages) {
      for (const [k, u] of s.mediaUsages) if (u.ref === ref) s.mediaUsages.delete(k);
      let n = 0;
      for (const { mediaId, blockId } of usages) {
        const key = `${mediaId} ${ref} ${blockId}`;
        if (!s.media.get(mediaId) || s.media.get(mediaId)!.deletedAt || s.mediaUsages.has(key))
          continue;
        s.mediaUsages.set(key, { mediaId, ref, blockId });
        n += 1;
      }
      return n;
    },
    idsOf: async () => [...s.media.keys()],
  };
}
