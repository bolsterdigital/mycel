// Media (TODO #10, ADR 004 rule 4 and 6, ADR 018 rule 7): one register of uploaded files per
// tenant. Mycel owns the record (id, checksum, sizes, editorial fields, usages, state); the bytes
// sit behind the `BlobStore` port under keys derived from the id, and content refers to a media
// id, never to a URL of a vendor. Alt text and "decorative" are not here: they belong to the use
// of an image in a block, not to the file (fundamentcheck 2026-10-21).
//
// Rejected: a `media_variants` table (variants are derived and only exist together, so they are
// one jsonb column of the asset) and the unmodified original kept privately (a photo with the GPS
// position of a source must not survive even in a leaked backup; whoever needs the pristine file
// keeps it outside Mycel).

import { z } from 'zod';
import { Locale } from '../i18n/locale.js';
import type { Actor } from '../principal.js';

/** What `media.upload` accepts. SVG is refused on purpose: it can carry scripts. */
export const MEDIA_CONTENT_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'application/pdf',
  'audio/mpeg',
] as const;
export const MediaContentType = z.enum(MEDIA_CONTENT_TYPES);
export type MediaContentType = z.infer<typeof MediaContentType>;

/** Decoded upload size; the base64 body is a third larger. */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
/** Decompression bombs: a small file that decodes into billions of pixels. */
export const MAX_PIXELS = 50_000_000;
/**
 * The longest side of a stored image (owner decision 2026-12-16): an upload is scaled down to fit
 * before the original and the variants are made from it. The library serves sites, and the
 * largest variant is 1920 wide; a full-resolution archive belongs in an external image archive
 * (DAM). Decoding a 50 MP upload once, not per variant, is what keeps the web process within a
 * small container. Rejected: keeping the original at full size (a 50 MP progressive JPEG took
 * 1.6 GB per upload) and a lower edge such as 2560 (a crop or a 2x hero at 1920 would have no
 * headroom).
 */
export const MAX_STORED_EDGE = 4096;

/**
 * Fixed variant widths; never upscaled, see `variantWidths`. A browser takes the first width at
 * least as wide as the displayed width times the device pixel ratio, so the step between two
 * neighbours is the most it can overshoot. From 640 up no step exceeds 1.25: a 358 px float on a
 * 2x screen (716 needed) gets w800, not w960. Below 640 the steps are wider, because a 2x image
 * under 240 px is a thumbnail that weighs little either way. Rejected: steps of 1.25 all the way
 * down (four more files per upload for images that cost a few KB) and fewer, wider steps (the
 * earlier 320/640/960/1280/1920 sent 2.7x the displayed width to a 2x screen).
 */
export const VARIANT_WIDTHS = [320, 480, 640, 800, 960, 1080, 1280, 1600, 1920] as const;
/** The largest step between neighbouring widths from 640 up; the test of `VARIANT_WIDTHS` holds it. */
export const VARIANT_MAX_STEP = 1.25;
export const VARIANT_FORMATS = ['avif', 'webp'] as const;
export const THUMB_WIDTH = 160;

/**
 * The shortest wait before a delete may remove the files (ADR 019 rule 8); the trash
 * below keeps them longer. The delay is the window in which a backup or export that began before the delete still
 * finds the files of a row its database snapshot holds: the backup (`BACKUP_MAX_SECONDS`, half of
 * this) and `exportTenant` fail rather than finish later than that. A soft-deleted asset is
 * already invisible and no longer counts against the storage limit, so nothing else waits.
 * Rejected: versioned objects in the bucket (no such thing for `BLOB_STORE=fs`, and a restore
 * would pick a version per object) and a maintenance window without purges (the backup container
 * and the worker would have to coordinate).
 */
export const MEDIA_PURGE_DELAY_MS = 24 * 60 * 60 * 1000;

/**
 * How long a deleted asset stays in the trash and can be restored. The daily sweep
 * removes the files after this, so it is also the floor `MEDIA_PURGE_DELAY_MS` promises to a
 * backup, and it must stay at least that long. Only an asset nothing uses can be deleted, so
 * nothing else is held for it; a deleted file is invisible and answers 404 at once, and the
 * bytes do not count against the storage limit. Rejected: 24 hours (a mistake found after a
 * weekend is gone) and keeping it until someone empties the trash (retention nobody decided).
 */
export const MEDIA_TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const restorableUntil = (deletedAt: Date): Date =>
  new Date(deletedAt.getTime() + MEDIA_TRASH_RETENTION_MS);

export type ImageFormat = 'jpeg' | 'png' | 'webp' | 'avif' | 'gif';
export type FileFormat = ImageFormat | 'pdf' | 'mp3';

export const FORMAT_OF: Record<MediaContentType, FileFormat> = {
  'image/jpeg': 'jpeg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
  'audio/mpeg': 'mp3',
};
export const CONTENT_TYPE_OF: Record<FileFormat, MediaContentType> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  pdf: 'application/pdf',
  mp3: 'audio/mpeg',
};
export const EXTENSION_OF: Record<FileFormat, string> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
  avif: 'avif',
  gif: 'gif',
  pdf: 'pdf',
  mp3: 'mp3',
};

export const MediaKind = z.enum(['image', 'document', 'audio']);
export type MediaKind = z.infer<typeof MediaKind>;
export const MediaAccess = z.enum(['public', 'restricted']);
export type MediaAccess = z.infer<typeof MediaAccess>;
export const MediaState = z.enum(['ready', 'failed']);
export type MediaState = z.infer<typeof MediaState>;

/** Localised and allowed to be empty (an image without a caption is normal). */
export const MediaCaption = z.record(Locale, z.string().max(1000));
/**
 * What kind of image the maker made: the site words and marks a credit by it ("Foto",
 * "Illustratie", "Beeld"). The kind belongs to the image, not to the person: one maker can
 * photograph one image and draw the next. A closed list, so the site has an icon and a word for
 * every value. Rejected: the kind on a person in the register (a photographer who also
 * illustrates would need two entries) and free text (no icon, no translation).
 */
export const CREDIT_KINDS = ['photo', 'illustration', 'other'] as const;
export const CreditKind = z.enum(CREDIT_KINDS);
export type CreditKind = z.infer<typeof CreditKind>;

/**
 * CIIIC lesson: the work and its maker, and the maker of the image, are two separate credits.
 * The image's maker keeps the stored key `photographer`, and `kind` says what they made; a credit
 * without `kind` is a photo (`creditKind`), so stored assets and revisions stay valid as they are.
 * Rejected: renaming the key to `maker`, which would rewrite every stored credit and revision.
 */
export const MediaCredit = z
  .object({
    work: z.object({ title: z.string().max(300), maker: z.string().max(300) }).nullable(),
    photographer: z.string().max(300).nullable(),
    kind: CreditKind.optional(),
    photographerPersonId: z.string().guid().nullable().optional(),
  })
  .strict();
export type MediaCredit = z.infer<typeof MediaCredit>;

/** The kind of a credit's image; a credit stored before kinds existed has none and is a photo. */
export const creditKind = (credit: Pick<MediaCredit, 'kind'>): CreditKind => credit.kind ?? 'photo';
export const MediaFocal = z
  .object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) })
  .strict();
export type MediaFocal = z.infer<typeof MediaFocal>;

/** Older rows have no mode. The marker is stored in the existing focal JSON. */
export const StoredMediaFocal = MediaFocal.extend({
  mode: z.enum(['auto', 'explicit']).optional(),
});
export type StoredMediaFocal = z.infer<typeof StoredMediaFocal>;

/**
 * The licence an image is used under, from a closed list: a site can name it and link
 * it, and a reuser can read it. The Creative Commons ones link to their 4.0 deed (CC0 to its 1.0
 * dedication); the rest are statements without a public text. `other` carries its own name in
 * `text`, and only `other` has one. Rejected: free text (the CIIIC lesson: "CC-BY", "cc by 4.0"
 * and "Creative Commons" for one licence, none of them linkable) and the full SPDX list (dozens
 * of software licences nobody picks for a photo).
 */
export const LICENCE_CODES = [
  'cc-by',
  'cc-by-sa',
  'cc-by-nc',
  'cc-by-nd',
  'cc0',
  'all-rights-reserved',
  'own-work',
  'permission',
  'other',
] as const;
export const LicenceCode = z.enum(LICENCE_CODES);
export type LicenceCode = z.infer<typeof LicenceCode>;

export const MediaLicence = z
  .object({ code: LicenceCode, text: z.string().trim().min(1).max(100).optional() })
  .strict()
  .refine((l) => (l.code === 'other') === (l.text !== undefined), {
    message: 'media.licence.text',
    path: ['text'],
  });
export type MediaLicence = z.infer<typeof MediaLicence>;

/** The public text a licence links to, or null for a statement that has none. */
export const LICENCE_URLS: Record<LicenceCode, string | null> = {
  'cc-by': 'https://creativecommons.org/licenses/by/4.0/',
  'cc-by-sa': 'https://creativecommons.org/licenses/by-sa/4.0/',
  'cc-by-nc': 'https://creativecommons.org/licenses/by-nc/4.0/',
  'cc-by-nd': 'https://creativecommons.org/licenses/by-nd/4.0/',
  cc0: 'https://creativecommons.org/publicdomain/zero/1.0/',
  'all-rights-reserved': null,
  'own-work': null,
  permission: null,
  other: null,
};

export const NO_CREDIT: MediaCredit = { work: null, photographer: null };
export const CENTRE: MediaFocal = { x: 0.5, y: 0.5 };

/**
 * A stored derivative. `name` is `w<width>`, `thumb`, or `file` for a kind that is delivered as
 * it was stored (a PDF, an animated GIF); the file on the site is `<name>.<extension>`.
 */
export const StoredVariant = z.object({
  name: z.string().regex(/^(w\d{1,5}|thumb|file)$/),
  format: z.enum(['avif', 'webp', 'gif', 'pdf', 'mp3']),
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  bytes: z.number().int().nonnegative(),
});
export type StoredVariant = z.infer<typeof StoredVariant>;

/** One row of `media` as the repository returns it. */
export interface MediaRecord {
  id: string;
  kind: MediaKind;
  contentType: MediaContentType;
  filename: string;
  checksum: string;
  sizeBytes: number;
  totalBytes: number;
  width: number | null;
  height: number | null;
  variants: StoredVariant[];
  access: MediaAccess;
  caption: Record<string, string>;
  credit: MediaCredit;
  source: string | null;
  licence: MediaLicence | null;
  focal: StoredMediaFocal;
  state: MediaState;
  /** The actor who uploaded it (ADR 009 rule 9), stored as `storedActor` (ADR 035 rule 4). */
  createdBy: Actor;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
  usageCount: number;
}

export type NewMedia = Omit<MediaRecord, 'usageCount' | 'deletedAt'>;

export type MediaPatch = Partial<
  Pick<MediaRecord, 'caption' | 'credit' | 'source' | 'licence' | 'focal' | 'access'>
>;

/** Variant file name on the site: `w960.avif`, `thumb.webp`, `file.pdf`. */
export const variantFile = (v: Pick<StoredVariant, 'name' | 'format'>): string =>
  `${v.name}.${EXTENSION_OF[v.format]}`;

/** Every key of one asset lives under this prefix, so an asset is one `list` away. */
export const mediaPrefix = (tenantId: string): string => `tenants/${tenantId}/media/`;
export const mediaKey = (tenantId: string, mediaId: string, file: string): string =>
  `${mediaPrefix(tenantId)}${mediaId}/${file}`;

/**
 * The private original of a raster image: the upload re-encoded at its own width without
 * metadata. A kind delivered as stored (`file`) has no separate original.
 */
export const originalFile = (m: Pick<MediaRecord, 'contentType' | 'variants'>): string | null =>
  m.variants.some((v) => v.name === 'file')
    ? null
    : `original.${EXTENSION_OF[FORMAT_OF[m.contentType]]}`;

/**
 * Every blob key of an asset: what `media.purge` deletes, and what a backup or export of a live
 * row must contain (`exportTenant`; `docker/backup/media-expected.sql` lists the same keys in SQL).
 */
export function mediaKeys(
  tenantId: string,
  m: Pick<MediaRecord, 'id' | 'contentType' | 'variants'>
): string[] {
  const original = originalFile(m);
  return [
    ...(original ? [mediaKey(tenantId, m.id, original)] : []),
    ...m.variants.map((v) => mediaKey(tenantId, m.id, variantFile(v))),
  ];
}

/**
 * An image's own width is added to the ladder only when it is at least this much wider than the
 * fixed width below it: a 1282 px photo would otherwise store w1280 and w1282, two near-identical
 * pairs of files (200 KB on the demo photo) for two pixels nobody sees.
 */
export const OWN_WIDTH_MIN_GAIN = 1.05;

/**
 * Which widths to render for an image `width` pixels wide: the fixed widths below it, plus its
 * own width when it is smaller than the largest fixed width and at least `OWN_WIDTH_MIN_GAIN`
 * wider than the fixed width below it, so a 1200 px image gets w320 to w1080 and w1200, a 1000 px
 * one stops at w960. An image narrower than the smallest fixed width gets its own width only.
 * Never upscaled. A 4000 px image stops at w1920: its full resolution stays private.
 */
export function variantWidths(width: number): number[] {
  const max = VARIANT_WIDTHS[VARIANT_WIDTHS.length - 1]!;
  const fixed: number[] = VARIANT_WIDTHS.filter((w) => w <= width);
  const below = fixed.at(-1);
  return width < max && (below === undefined || width >= below * OWN_WIDTH_MIN_GAIN)
    ? [...fixed, width]
    : fixed;
}

/** The view every front shows (`media.get`, `media.list`, upload and update). */
export const MediaView = z.object({
  id: z.string().guid(),
  kind: MediaKind,
  contentType: MediaContentType,
  filename: z.string(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  sizeBytes: z.number().int().nonnegative(),
  totalBytes: z.number().int().nonnegative(),
  checksum: z.string(),
  access: MediaAccess,
  caption: MediaCaption,
  credit: MediaCredit,
  source: z.string().nullable(),
  licence: MediaLicence.nullable(),
  focal: StoredMediaFocal,
  state: MediaState,
  usageCount: z.number().int().nonnegative(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
  variants: z.array(
    z.object({
      name: z.string(),
      format: z.string(),
      width: z.number().int().nullable(),
      height: z.number().int().nullable(),
      /** Site-relative; empty for a restricted asset (a reader gets a signed path, #19). */
      path: z.string(),
    })
  ),
});
export type MediaView = z.infer<typeof MediaView>;

/** The name as uploaded, without any directory part, trimmed; control characters refused. */
export const Filename = z
  .string()
  .transform((name) => (name.split(/[\\/]/).at(-1) ?? '').trim())
  .pipe(
    z
      .string()
      .min(1, 'media.filename.empty')
      .max(200, 'media.filename.too-long')
      // eslint-disable-next-line no-control-regex
      .regex(/^[^\u0000-\u001f\u007f"]+$/, 'media.filename.invalid')
  );
