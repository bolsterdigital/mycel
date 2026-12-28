// Three ports, three responsibilities (fundamentcheck 2026-10-21: storage, processing and
// delivery apart), plus the repository. Storage can move from a directory to a bucket, sharp can
// be replaced, and a CDN can take over delivery, without any content changing: content carries
// media ids only (ADR 004 rule 4).
//
// Rejected: URLs in the `image` block (vendor lock-in inside content) and a public bucket with
// direct links (originals and restricted media would then have an address).

import type { VideoRecord, VideoUpload } from './video-model.js';
import type { Signer } from '../ports.js';
import type { MediaFilter, MediaOrder } from './listing.js';
import type { ImageFormat, MediaFocal, MediaPatch, MediaRecord, NewMedia } from './model.js';
import type { FontKey } from '../theme/fonts.js';
import type { ChartImageColours } from '../theme/chart-image.js';
import type { ChartLanguage, ChartSpec } from '@mycel/chart/check';

/** Part of a file, both ends included, as HTTP counts them: `{ start: 0, end: 9 }` is ten bytes. */
export interface ByteRange {
  start: number;
  end: number;
}

/**
 * Bytes under keys. Keys are paths (`tenants/<id>/media/<id>/w960.avif`); `put` is idempotent on
 * the key (the same key gets the same bytes). No URLs come out of this port: a bucket is never
 * public, delivery is `MediaDelivery`'s business.
 */
export interface BlobStore {
  put(key: string, bytes: Uint8Array, options: { contentType: string }): Promise<void>;
  /**
   * `put` from a local file without holding it in memory (TODO #28: an export archive can be
   * gigabytes). A reader never sees half a file: the key appears when the write completed.
   */
  putFile(key: string, path: string, options: { contentType: string }): Promise<void>;
  get(key: string): Promise<Uint8Array | null>;
  /**
   * The bytes under `key` in chunks, never all at once; null for a missing key. With a `range`
   * the store reads only those: an end past the file stops at the file's own, a start past it
   * gives nothing, and a range that is none (`end` before `start`, a fraction) throws. A reader
   * that stops early ends the iteration, which closes the file or the connection behind it.
   */
  getStream(key: string, range?: ByteRange): Promise<AsyncIterable<Uint8Array> | null>;
  head(key: string): Promise<{ size: number; contentType: string } | null>;
  /** A missing key is not an error. */
  delete(keys: readonly string[]): Promise<void>;
  /** Every key under `prefix`, with when it was last written (the orphan sweep's age test). */
  list(prefix: string): AsyncIterable<{ key: string; size: number; modifiedAt: Date }>;
}

export interface ImageProbe {
  format: ImageFormat;
  /** After EXIF orientation is applied: what a viewer sees. */
  width: number;
  height: number;
  /**
   * Frames of an animation, 1 for a still. A decoder loads every frame of an animation at once,
   * so the pixel limit counts `width * height * pages`, not one frame.
   */
  pages: number;
}

export interface RenderOptions {
  width: number;
  format: ImageFormat;
  /** Always true: there is no option to keep metadata, the field documents the promise. */
  stripMetadata: true;
}

export interface OpenOptions {
  /** What `probe` found: a GIF keeps its frames, so it is opened differently from a still. */
  format: ImageFormat;
  /** The longest side the opened image may have; a larger image is scaled down to fit. */
  maxEdge: number;
}

/**
 * An image decoded once, oriented, and scaled down to fit `maxEdge`. Every `render` reads from
 * these pixels, never from the uploaded file again, so a large photo is decoded one time per
 * upload instead of once per variant. `width` and `height` are what a viewer sees.
 */
export interface OpenedImage {
  width: number;
  height: number;
  /** Never wider than the opened image: a larger `width` gives the opened size. */
  render(options: RenderOptions): Promise<{ bytes: Uint8Array; width: number; height: number }>;
}

/** The size every generated share card has: what Open Graph previews ask for. */
export const SHARE_CARD_WIDTH = 1200;
export const SHARE_CARD_HEIGHT = 630;

/**
 * What a generated share card shows, as bytes and values the core already checked: the
 * title in one locale, the site's heading face and primary colours, a public photo and the logo.
 */
export interface ShareCardDrawing {
  title: string;
  /** The heading font, which the adapter draws at its regular weight. */
  font: FontKey;
  /** `#rrggbb`, the primary role pair of the light palette. */
  background: string;
  foreground: string;
  photo: { bytes: Uint8Array; focal: MediaFocal } | null;
  logo: Uint8Array | null;
}

/**
 * The two shapes a chart is drawn in as an image. `og` is a link preview: the size of every share
 * card, with the title, note, source and logo in it. `mail` is the drawing alone, because the mail
 * words the rest beside it: at most 1200 wide and as high as the chart needs, so its smallest
 * letters stay 12 px in a mail of 552 px and 9 px on a phone that shows it at 342.
 */
export type ChartImageFormat = 'og' | 'mail';

/**
 * What a chart image shows, as values the core already checked: one chart in one locale
 * (`chartSpec`, for which `checkChart` found nothing), the site's fonts and light colours
 * (`chartImageColours`), and the logo's bytes. No URL: the adapter reads nothing itself.
 */
export interface ChartImageDrawing {
  spec: ChartSpec;
  /** Numbers, months and the fixed phrases (`chartLanguage` of the locale). */
  language: ChartLanguage;
  format: ChartImageFormat;
  /** Both drawn at their regular weight, like the share card's title. */
  headingFont: FontKey;
  bodyFont: FontKey;
  colours: ChartImageColours;
  /**
   * The logo at the bottom right, on a plate of `background` where that differs from the page: a
   * logo is made for the colour of the site's header. Without one the site's name, or nothing.
   * Only in `og`.
   */
  logo: { bytes: Uint8Array; background: string } | null;
  siteName: string | null;
}

export interface ChartImage {
  /** A PNG of `width` by `height`. */
  bytes: Uint8Array;
  width: number;
  height: number;
  /** The title, the chart in one sentence and the source, in the drawing's language. */
  alt: string;
}

/** A square cut from a picture around its focal point, `size` pixels a side. */
export interface SquareCover {
  bytes: Uint8Array;
  focal: MediaFocal;
  /** At most the picture's shorter side: it is never enlarged. */
  size: number;
}

/**
 * Image processing. `probe` reads the header only (magic bytes and dimensions), so a decompression
 * bomb is caught before anything is decoded; `open` decodes once, applies the EXIF orientation and
 * scales down to `maxEdge`, and its renders write no metadata at all. A GIF keeps all its frames.
 */
export interface ImageProcessor {
  probe(bytes: Uint8Array): Promise<ImageProbe | null>;
  open(bytes: Uint8Array, options: OpenOptions): Promise<OpenedImage>;
  /** A PNG of `SHARE_CARD_WIDTH` by `SHARE_CARD_HEIGHT`. */
  shareCard(card: ShareCardDrawing): Promise<Uint8Array>;
  /** An RGB JPEG without transparency or metadata: a podcast's cover. */
  squareCover(cover: SquareCover): Promise<Uint8Array>;
  /** A chart as a PNG with its alternative text; throws on a chart `checkChart` refuses. */
  chartImage(drawing: ChartImageDrawing): Promise<ChartImage>;
}

/**
 * Where a variant is delivered. The default (`appDelivery`) is a path on the site itself; a CDN
 * or image service is another implementation of this port and changes no content.
 */
export interface MediaDelivery {
  /** `file` is the variant file name (`w960.avif`). */
  variantPath(mediaId: string, file: string): string;
  /**
   * The same path with `?exp=&sig=`, for a restricted asset (ADR 018 rule 7); `scope` (a reader's
   * `readerMediaScope`) is signed with it and travels as `for`.
   */
  signedVariantPath(
    signer: Signer,
    mediaId: string,
    file: string,
    expiresAt: Date,
    scope?: string
  ): Promise<string>;
}

export interface MediaListQuery extends MediaFilter {
  /** Newest first when absent (`listing.ts`). */
  order?: MediaOrder | undefined;
  /** The id of the last item of the previous page, in the same order. */
  cursor?: string | undefined;
  /** Rows to skip: what a numbered page asks. */
  offset?: number | undefined;
  limit: number;
}

export interface MediaUsage {
  mediaId: string;
  blockId: string;
}

export interface MediaRepository {
  /** Serialise uploads of this tenant until the transaction ends (the storage cap). */
  lock(): Promise<void>;
  /** Soft-deleted rows too, with `deletedAt` set; the service decides what that means. */
  get(id: string): Promise<MediaRecord | null>;
  /** In the query's order, without soft-deleted rows. */
  list(query: MediaListQuery): Promise<MediaRecord[]>;
  /** How many rows the filter matches, whatever the position. */
  count(filter: MediaFilter): Promise<number>;
  insert(media: NewMedia): Promise<void>;
  update(id: string, patch: MediaPatch, at: Date): Promise<boolean>;
  softDelete(id: string, at: Date): Promise<boolean>;
  /** Back to live, only if it was soft-deleted. */
  restore(id: string, at: Date): Promise<boolean>;
  /** The trash: rows deleted after `since`, most recently deleted first. */
  listTrash(query: {
    since: Date;
    offset?: number | undefined;
    limit: number;
  }): Promise<MediaRecord[]>;
  countTrash(since: Date): Promise<number>;
  /** Rows deleted at or before `before`: what the sweep may remove. */
  expiredTrash(before: Date, limit: number): Promise<MediaRecord[]>;
  /** Removes the row and its usages, only once it was soft-deleted. */
  hardDelete(id: string): Promise<boolean>;
  /**
   * Replace every usage recorded under `ref` (`item:<id>:rev:<id>`, `og:<...>`) with `usages`, in
   * the caller's transaction. Saving a block tree calls this; a soft-deleted or
   * unknown media id is skipped. Returns how many usages it recorded.
   */
  replaceUsages(ref: string, usages: readonly MediaUsage[]): Promise<number>;
  /** Every media id of this tenant, soft-deleted ones included (the orphan sweep). */
  idsOf(): Promise<string[]>;
}

export interface VideoRepository {
  get(id: string): Promise<VideoRecord | null>;
  list(): Promise<VideoRecord[]>;
  insert(record: VideoRecord): Promise<void>;
  update(
    id: string,
    patch: Partial<
      Pick<
        VideoRecord,
        | 'durationSeconds'
        | 'hasSource'
        | 'trashedAt'
        | 'draftTracks'
        | 'publishedTracks'
        | 'draftChapters'
        | 'publishedChapters'
        | 'watchPages'
      >
    >
  ): Promise<void>;
  upload(id: string): Promise<VideoUpload | null>;
  byUploadKey(key: string): Promise<VideoUpload | null>;
  saveUpload(upload: VideoUpload): Promise<void>;
  usage(except?: string): Promise<{ storageBytes: number; durationSeconds: number }>;
  used(id: string): Promise<boolean>;
}

/** What became of the audio of one retained original in one encoding (`video-audio.ts`). */
export interface VideoAudio {
  videoId: string;
  sourceVersion: number;
  profile: string;
  state: 'ready' | 'over-limit' | 'no-audio' | 'failed';
  /** Names the blob (`videoAudioKey`); like the digest and the duration, only when ready. */
  fileId: string | null;
  /** The size of the file, or for `over-limit` what it needs. */
  bytes: number | null;
  sha256: string | null;
  durationMs: number | null;
  updatedAt: Date;
}

export interface VideoAudioRepository {
  of(videoId: string): Promise<VideoAudio[]>;
  /** Insert, or replace the row of the same original and profile. */
  save(audio: VideoAudio): Promise<void>;
  /** Drop every other row of the video; the file ids they named. */
  removeOthers(
    videoId: string,
    keep: Pick<VideoAudio, 'sourceVersion' | 'profile'>
  ): Promise<string[]>;
  /**
   * Live, ready videos whose current original has no row in `profile`, oldest first, then those
   * that did not fit, with the bytes they need.
   */
  owed(
    profile: string
  ): Promise<{ videoId: string; sourceVersion: number; bytes: number | null }[]>;
  fileIds(): Promise<string[]>;
}

export interface ExtractedAudio {
  bytes: number;
  sha256: string;
  durationMs: number;
}

/**
 * Decodes a recording and encodes its first audio track in `AUDIO_PROFILE`, on the timeline of the
 * picture and without any metadata of the original. The bytes are untrusted: an implementation
 * keeps the codec away from the network, the configuration and every file but its own.
 */
export interface AudioExtractor {
  /**
   * `store` gets the finished file, which is gone once it returns. `refused` is an answer about
   * the recording; a fault of the machine throws, as does `signal`.
   */
  extract(
    source: { bytes: AsyncIterable<Uint8Array>; size: number; signal: AbortSignal },
    store: (file: { path: string }) => Promise<void>
  ): Promise<
    { kind: 'done'; audio: ExtractedAudio } | { kind: 'refused'; reason: 'no-audio' | 'failed' }
  >;
}

export interface VideoProviderStatus {
  state: 'upload' | 'encoding' | 'failed' | 'complete';
  durationSeconds: number;
  storageBytes: number;
  mp4Height: number | null;
}

export interface VideoProvider {
  libraryId: string;
  /** The origin `signPlayback` addresses (`https://<pull zone>`), for a page's CSP. */
  playbackOrigin: string;
  create(intentId: string): Promise<string>;
  find(intentId: string): Promise<string | null>;
  status(id: string, now: Date): Promise<VideoProviderStatus>;
  retainSource(id: string, key: string, blobs: BlobStore, now: Date): Promise<void>;
  signUpload(id: string, expiresAt: Date): { signature: string; expires: number };
  signPlayback(id: string, mp4Height: number, expiresAt: Date): { hls: string; mp4: string };
}

declare module '../ports.js' {
  interface TransactionContext {
    media: MediaRepository;
    videos: VideoRepository;
    videoAudio: VideoAudioRepository;
    videoProvider: VideoProvider | null;
    blobs: BlobStore;
    images: ImageProcessor;
    delivery: MediaDelivery;
  }
}
