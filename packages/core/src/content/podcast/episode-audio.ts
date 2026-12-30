// An episode's own MP3 (ADR 046 rules 3, 4 and 7): uploaded in parts, measured here, and kept
// outside the media register. It has no media id, no `access` and no address of its own; an episode
// names it (`podcast.audioId`) and `episodes.ts` decides who hears it.
//
// The parts are how the file is stored, not only how it travels. Each is a blob of `partBytes`
// under the file's id, and a reader gets them as one file (`episodeAudioBlob`). So a recording of
// hours never stands in memory whole, not in an upload, a download, an export or an import, and the
// last part completes the file at once. Parts arrive in order, because the measurement walks the
// file (`media/mp3.ts`). A part that was already received answers as it did, so a client that lost
// an answer asks `get` and goes on from there.
//
// `create` takes the whole size out of the site's storage under the media lock, so no upload that
// was let in fails halfway for want of room. A file that no revision names goes after a day with
// the media sweep, an unfinished upload included.
//
// Rejected: joining the parts into one blob (gigabytes read and written again for the same bytes,
// in a request or a job that can fail), a grant to upload straight to the bucket (not every store
// has one, and the size and length would be the browser's word), a second, larger
// `MAX_UPLOAD_BYTES` (the library's files are held in memory whole), and a file that belongs to one
// article (a duplicate of that article would lose its sound).
import { z } from 'zod';
import { withinLimit } from '../../entitlements/guards.js';
import { notFound, UseCaseError } from '../../errors.js';
import { isMp3, MP3_START, mp3Duration, scanMp3, type Mp3Scan } from '../../media/mp3.js';
import type { BlobStore, ByteRange } from '../../media/ports.js';
import { Filename } from '../../media/model.js';
import type { TransactionContext } from '../../ports.js';
import { defineUseCase } from '../../registry.js';
import { base64ToBytes, bytesToBase64 } from '../../util/bytes.js';
import { sha256Hex, sha256HexOfBytes } from '../../util/digest.js';
import { exampleId } from '../../util/ids.js';
import { errorFields } from '../../util/log.js';
import '../ports.js';
import '../../entitlements/ports.js';

const MB = 1024 * 1024;
/** Three and a half hours at 320 kbit/s, or nine at the 128 that directories advise. */
export const MAX_EPISODE_AUDIO_BYTES = 512 * MB;
/** Well under what one request may carry on every front, base64 included. */
export const EPISODE_AUDIO_PART_BYTES = 8 * MB;

/** One uploaded file; it is ready once `durationMs` is known. */
export interface EpisodeAudio {
  id: string;
  filename: string;
  /** Of the whole file, as `create` was told and the parts had to add up to. */
  bytes: number;
  /** Of every part but the last. */
  partBytes: number;
  /** The SHA-256 of each part received, in order. */
  parts: string[];
  /** The measurement between two parts; null once the file is complete. */
  scan: Mp3Scan | null;
  durationMs: number | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface EpisodeAudioRepository {
  get(id: string): Promise<EpisodeAudio | null>;
  /** `get`, holding the row until the transaction ends: two parts at once take turns. */
  lock(id: string): Promise<EpisodeAudio | null>;
  insert(file: EpisodeAudio): Promise<void>;
  /** Stores the parts, the measurement and the duration. */
  save(file: EpisodeAudio): Promise<void>;
  /** Whether any revision of an article names the file, an old one included: it can be restored. */
  named(id: string): Promise<boolean>;
  remove(id: string): Promise<void>;
  /** Drops the rows that no revision names and nothing changed since `before`. */
  removeUnnamed(before: Date): Promise<void>;
  ids(): Promise<string[]>;
}

const prefixOf = (tenantId: string) => `tenants/${tenantId}/episode-audio/`;
const partKey = (tenantId: string, id: string, index: number) =>
  `${prefixOf(tenantId)}${id}/${String(index).padStart(4, '0')}`;

const partCount = ({ bytes, partBytes }: Pick<EpisodeAudio, 'bytes' | 'partBytes'>) =>
  Math.ceil(bytes / partBytes);

type StoredFile = Pick<EpisodeAudio, 'id' | 'bytes' | 'partBytes'>;

/** The blobs a complete file consists of: what an archive of the site must hold. */
export const episodeAudioKeys = (tenantId: string, file: StoredFile): string[] =>
  Array.from({ length: partCount(file) }, (_, index) => partKey(tenantId, file.id, index));

/** Fingerprints the bytes: the parts' own digests, digested. */
export const episodeAudioVersion = (file: Pick<EpisodeAudio, 'parts'>): Promise<string> =>
  sha256Hex(file.parts.join(''));

/**
 * The parts as the one file they are, with what a delivery asks of a store: its size, and its
 * bytes or a range of them. The key it is asked for is its caller's name for the file.
 */
export function episodeAudioBlob(
  blobs: Pick<BlobStore, 'head' | 'getStream'>,
  tenantId: string,
  file: StoredFile
): Pick<BlobStore, 'head' | 'getStream'> {
  const keys = episodeAudioKeys(tenantId, file);
  const { bytes, partBytes } = file;
  async function* read({ start, end }: ByteRange) {
    for (let index = Math.floor(start / partBytes); index * partBytes <= end; index++) {
      const from = index * partBytes;
      const part = await blobs.getStream(keys[index]!, {
        start: Math.max(start - from, 0),
        end: Math.min(end - from, partBytes - 1),
      });
      if (!part) throw new Error('a part of this episode is not in the blob store');
      yield* part;
    }
  }
  return {
    async head() {
      // The last part is written last, so with it the others are there.
      const last = await blobs.head(keys.at(-1)!);
      return last && { size: bytes, contentType: 'audio/mpeg' };
    },
    getStream: async (_key, range) =>
      read({ start: range?.start ?? 0, end: Math.min(range?.end ?? bytes - 1, bytes - 1) }),
  };
}

const EpisodeAudioView = z.object({
  id: z.string().guid(),
  filename: z.string(),
  bytes: z.number().int().positive(),
  /** Every part but the last has this many bytes. */
  partBytes: z.number().int().positive(),
  parts: z.number().int().positive(),
  /** Parts received; the next one to send has this index. */
  received: z.number().int().nonnegative(),
  state: z.enum(['uploading', 'ready']),
  /** The measured length; null until the file is complete. */
  seconds: z.number().int().nonnegative().nullable(),
});

const toView = (file: EpisodeAudio): z.infer<typeof EpisodeAudioView> => ({
  id: file.id,
  filename: file.filename,
  bytes: file.bytes,
  partBytes: file.partBytes,
  parts: partCount(file),
  received: file.parts.length,
  state: file.durationMs === null ? 'uploading' : 'ready',
  seconds: file.durationMs === null ? null : Math.round(file.durationMs / 1000),
});

const FileId = z.string().guid();
const invalid = (path: string, message: string, detail: string) =>
  new UseCaseError('invalid_input', detail, [{ path, message }]);

export const createEpisodeAudio = defineUseCase({
  name: 'content.episode_audio.create',
  kind: 'command',
  description:
    'Start uploading the MP3 of a podcast episode, at most 512 MB: names the file and its size, which counts towards the storage of the site from now on. Send its bytes with content.episode_audio.upload in parts of partBytes, then name the file as podcast.audioId in the article. A file no article names is removed after a day.',
  requires: 'content:write',
  consumes: 'media.storage_max_bytes',
  input: z.strictObject({
    filename: Filename,
    bytes: z
      .number()
      .int()
      .min(1, 'media.bytes.empty')
      .max(MAX_EPISODE_AUDIO_BYTES, 'content.episode-audio.too-large'),
  }),
  output: EpisodeAudioView,
  examples: [{ input: { filename: 'aflevering-1.mp3', bytes: 28_800_000 } }],
  async handler(ctx, { filename, bytes }) {
    await ctx.media.lock();
    withinLimit(ctx, 'media.storage_max_bytes', await ctx.usage.storageBytes(), bytes);
    const now = ctx.clock.now();
    const file: EpisodeAudio = {
      id: ctx.ids.next(),
      filename,
      bytes,
      partBytes: EPISODE_AUDIO_PART_BYTES,
      parts: [],
      scan: MP3_START,
      durationMs: null,
      createdAt: now,
      updatedAt: now,
    };
    await ctx.episodeAudio.insert(file);
    return toView(file);
  },
});

export const uploadEpisodeAudio = defineUseCase({
  name: 'content.episode_audio.upload',
  kind: 'command',
  description:
    'Send one part of an episode file as base64: partBytes bytes, or what is left for the last. Parts go in order, starting at index 0; sending one again is safe. The last part completes the file, measures its length and refuses what is not an MP3.',
  requires: 'content:write',
  // `create` took the whole size already.
  consumes: null,
  input: z.strictObject({
    id: FileId,
    index: z.number().int().min(0),
    bytes: z
      .string()
      .min(1, 'media.bytes.empty')
      .max(Math.ceil(EPISODE_AUDIO_PART_BYTES / 3) * 4, 'content.episode-audio.part-size')
      .regex(/^[A-Za-z0-9+/]*={0,2}$/, 'media.bytes.base64'),
  }),
  output: EpisodeAudioView,
  examples: [
    { input: { id: exampleId(0xe001), index: 0, bytes: bytesToBase64(Uint8Array.of(255, 251)) } },
  ],
  async handler(ctx, { id, index, bytes: encoded }) {
    const file = await ctx.episodeAudio.lock(id);
    if (!file) throw notFound('episode audio');
    let bytes: Uint8Array;
    try {
      bytes = base64ToBytes(encoded);
    } catch {
      throw invalid('bytes', 'media.bytes.base64', 'bytes is not valid base64');
    }
    const digest = await sha256HexOfBytes(bytes);
    if (index < file.parts.length) {
      if (file.parts[index] === digest) return toView(file);
      throw new UseCaseError('conflict', `part ${index} was received with other bytes`, [
        { path: 'index', message: 'content.episode-audio.part-differs' },
      ]);
    }
    const next = file.parts.length;
    if (index !== next || !file.scan)
      throw new UseCaseError('conflict', `the next part is ${next}`, [
        {
          path: 'index',
          message: 'content.episode-audio.part-order',
          params: { next: String(next) },
        },
      ]);
    const expected = Math.min(file.partBytes, file.bytes - next * file.partBytes);
    if (bytes.length !== expected)
      throw invalid(
        'bytes',
        'content.episode-audio.part-size',
        `part ${index} has ${bytes.length} bytes and not ${expected}`
      );
    if (index === 0 && !isMp3(bytes))
      throw invalid('bytes', 'content.episode-audio.not-mp3', 'the file is not an MP3');
    const scan = scanMp3(file.scan, bytes);
    const last = next + 1 === partCount(file);
    const durationMs = last ? mp3Duration(scan) : null;
    if (last && durationMs === null)
      throw invalid('bytes', 'content.episode-audio.not-mp3', 'the file has no sound to measure');
    // Before the row: a row never names a part that is not there. A part whose transaction fails is
    // written again by the next attempt, or goes with the sweep.
    await ctx.blobs.put(partKey(ctx.principal.tenantId, id, index), bytes, {
      contentType: 'audio/mpeg',
    });
    const saved: EpisodeAudio = {
      ...file,
      parts: [...file.parts, digest],
      scan: last ? null : scan,
      durationMs,
      updatedAt: ctx.clock.now(),
    };
    await ctx.episodeAudio.save(saved);
    return toView(saved);
  },
});

export const getEpisodeAudio = defineUseCase({
  name: 'content.episode_audio.get',
  kind: 'query',
  description:
    'Get the uploaded file of an episode: its name, size and measured length, and while it is still uploading the index of the part to send next.',
  requires: 'content:read',
  input: z.strictObject({ id: FileId }),
  output: EpisodeAudioView,
  examples: [{ input: { id: exampleId(0xe001) } }],
  async handler(ctx, { id }) {
    const file = await ctx.episodeAudio.get(id);
    if (!file) throw notFound('episode audio');
    return toView(file);
  },
});

export const deleteEpisodeAudio = defineUseCase({
  name: 'content.episode_audio.delete',
  kind: 'command',
  description:
    'Delete an uploaded episode file that no version of an article names, or stop its upload, and give its storage back. Refused with conflict while a version names it.',
  requires: 'content:write',
  input: z.strictObject({ id: FileId }),
  output: z.object({ id: FileId }),
  examples: [{ input: { id: exampleId(0xe001) } }],
  async handler(ctx, { id }) {
    // The lock a save with a podcast takes (`referenceIssues`): whichever commits second sees the
    // other.
    await ctx.media.lock();
    const file = await ctx.episodeAudio.lock(id);
    if (!file) throw notFound('episode audio');
    if (await ctx.episodeAudio.named(id))
      throw new UseCaseError('conflict', 'a version of an article names this file', [
        { path: 'id', message: 'content.episode-audio.in-use' },
      ]);
    await ctx.episodeAudio.remove(id);
    try {
      await ctx.blobs.delete(episodeAudioKeys(ctx.principal.tenantId, file));
    } catch (e) {
      ctx.log.warn('episode audio: the parts stay for the sweep', { id, ...errorFields(e) });
    }
    return { id };
  },
});

/** Parts whose file has no row, older than `cutoff`; a younger one may still be committed. */
export async function orphanedEpisodeAudio(
  ctx: TransactionContext,
  cutoff: number
): Promise<string[]> {
  const known = new Set(await ctx.episodeAudio.ids());
  const prefix = prefixOf(ctx.principal.tenantId);
  const stale: string[] = [];
  for await (const { key, modifiedAt } of ctx.blobs.list(prefix))
    if (!known.has(key.slice(prefix.length).split('/')[0]!) && modifiedAt.getTime() < cutoff)
      stale.push(key);
  return stale;
}
