// A site's own heading and body font (ADR 013 rule 1, amendment of 2026-11-26; MY-302): a family
// per role, uploaded as woff2 faces with the licence the uploader confirmed, served from the
// site's own hostname. An uploaded family replaces the theme's catalogue font for that role on
// the site; the catalogue font stays the fallback where the file cannot load and the face of mail
// and the share card, which cannot carry a licensed web font.
//
// Writing is the hoster's (ADR 013 rule 1, amendments of 2026-11-26 and 2026-12-31): the command
// `mycel fonts` on the server (packages/db/src/theme/site-fonts.ts), and `site.font.upload` and
// `site.font.delete` for a key the hoster issued for the site (`hosterOnly`). A capability cannot
// say that, because `tenant:admin` holds every capability, so an administrator of the site and a
// key the site made itself are refused by the registry, whatever they hold. Both writers share
// the rules here and the one write of the port; reading is the query `site.font.list`, so the
// admin, the renderer and an agent see the same families.
//
// Rejected: an external font kit (Adobe Fonts, Fonts.com) as the route (a third-party request on
// every page, ADR 009 rule 4; an ADR 022 exception per site, not built), a font URL in the theme
// (the same), and a `'site'` key in the theme's font enum (mail, share card and presets would each
// need a branch for a font they cannot use).

import { z } from 'zod';
import { defineUseCase } from '../registry.js';
import { UseCaseError, notFound } from '../errors.js';
import { FONT_CATEGORIES } from './fonts.js';
import { BRAND_LIMITS } from './assets.js';
import { base64ToBytes } from '../util/bytes.js';
import { sha256HexOfBytes } from '../util/digest.js';
import './ports.js';

/** The audit operations of the platform's two font operations; the storage catalog names them. */
export const SITE_FONT_UPLOAD = 'platform.site.font.upload';
export const SITE_FONT_REMOVE = 'platform.site.font.remove';
export const SITE_FONT_PLATFORM_OPERATIONS: readonly string[] = [
  SITE_FONT_UPLOAD,
  SITE_FONT_REMOVE,
];

export const SiteFontRole = z.enum(['heading', 'body']);
export type SiteFontRole = z.infer<typeof SiteFontRole>;
export const SiteFontStyle = z.enum(['normal', 'italic']);
export type SiteFontStyle = z.infer<typeof SiteFontStyle>;

/** A face's weight: the CSS steps from 100 to 900. A variable font is uploaded per static face. */
export const SiteFontWeight = z
  .number()
  .int()
  .min(100)
  .max(900)
  .refine((w) => w % 100 === 0, 'site.font.weight');

/** Faces per role: four weights in roman and italic. Bounds what one page can make a visitor fetch. */
export const SITE_FONT_FACES_MAX = 8;
/** The largest face, in bytes: the wordmark's limit, checked by the same woff2 validator. */
export const SITE_FONT_FACE_MAX_BYTES = BRAND_LIMITS.font;

const LABEL = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;
/** A hostname the licence names, lower case ASCII; `*.` allows the subdomains of one domain. */
export const LicenceDomain = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .refine((d) => {
    const labels = (d.startsWith('*.') ? d.slice(2) : d).split('.');
    return labels.length >= 2 && labels.every((l) => LABEL.test(l));
  }, 'site.font.licence.domain');

/**
 * What the uploader states about the licence. `holder` is who bought it (normally the client),
 * `source` where (a foundry or reseller), `domains` the hostnames it covers. Uploading at all is
 * the confirmation that it allows self-hosting there; the row records when.
 */
export const SiteFontLicence = z
  .object({
    holder: z.string().trim().min(1).max(200),
    source: z.string().trim().min(1).max(200),
    domains: z.array(LicenceDomain).min(1).max(20),
  })
  .strict();
export type SiteFontLicence = z.infer<typeof SiteFontLicence>;

/**
 * The family name as the admin shows it. Never written into CSS: the stylesheet names the face
 * `Mycel Site Heading` or `Mycel Site Body` (`siteFontFamily`), so this text has no grammar to
 * escape from.
 */
export const SiteFontFamilyName = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^\p{Cc}]+$/u, 'site.font.family');

export const SiteFontFamilyInput = z
  .object({
    role: SiteFontRole,
    family: SiteFontFamilyName,
    category: z.enum(FONT_CATEGORIES),
    licence: SiteFontLicence,
  })
  .strict();
export type SiteFontFamilyInput = z.infer<typeof SiteFontFamilyInput>;

export const SiteFontFace = z.object({
  weight: SiteFontWeight,
  style: SiteFontStyle,
  /** Hex sha256 of the bytes: the file name carries its start, so a new upload is a new URL. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.number().int().positive(),
});
export type SiteFontFace = z.infer<typeof SiteFontFace>;

export const SiteFont = z.object({
  role: SiteFontRole,
  family: z.string(),
  category: z.enum(FONT_CATEGORIES),
  licence: SiteFontLicence.extend({ confirmedAt: z.string().datetime() }),
  updatedAt: z.string().datetime(),
  faces: z.array(SiteFontFace),
});
export type SiteFont = z.infer<typeof SiteFont>;

/** The CSS family a role's uploaded font is declared as; fixed text, never the uploaded name. */
export const siteFontFamily = (role: SiteFontRole): string =>
  role === 'heading' ? 'Mycel Site Heading' : 'Mycel Site Body';

/** The file name a face is served at under `/_font/`: role, weight, style and the hash start. */
export const siteFontFile = (
  role: SiteFontRole,
  face: Pick<SiteFontFace, 'weight' | 'style' | 'sha256'>
): string => `${role}-${face.weight}-${face.style}-${face.sha256.slice(0, 16)}.woff2`;

/**
 * The face of `faces` a page preloads for text at `weight`: the roman nearest to that weight (the
 * lighter one on a tie), or none without a roman. Approximates CSS font matching, which is enough
 * for a preload hint: a miss costs one fetch, never the wrong face.
 */
export function preloadFace(faces: readonly SiteFontFace[], weight: number): SiteFontFace | null {
  const romans = faces.filter((f) => f.style === 'normal');
  if (!romans.length) return null;
  return romans.reduce((best, f) =>
    Math.abs(f.weight - weight) < Math.abs(best.weight - weight) ? f : best
  );
}

/**
 * Whether adding or replacing one face keeps the role within its bounds; the platform operation
 * checks this before it writes. A different family name for an existing role is a replacement of
 * the whole family, which the caller asks for explicitly, so a typo never mixes two families.
 */
export function checkSiteFontFace(
  existing: SiteFont | null,
  input: SiteFontFamilyInput,
  face: { weight: number; style: SiteFontStyle; size: number },
  replaceFamily: boolean
): void {
  const fail = (message: string) => new UseCaseError('invalid_input', message);
  if (face.size > SITE_FONT_FACE_MAX_BYTES) throw fail('site.font.size');
  if (!SiteFontWeight.safeParse(face.weight).success) throw fail('site.font.weight');
  if (!existing || replaceFamily) return;
  if (existing.family !== input.family) throw fail('site.font.family.other');
  const kept = existing.faces.filter((f) => f.weight !== face.weight || f.style !== face.style);
  if (kept.length + 1 > SITE_FONT_FACES_MAX) throw fail('site.font.faces.max');
}

export const listSiteFonts = defineUseCase({
  name: 'site.font.list',
  kind: 'query',
  description:
    "Read this site's own uploaded heading and body fonts: family, fallback category, licence and faces. Only the hoster uploads: `site.font.upload` with a key the hoster issued, or `mycel fonts` on the server.",
  requires: 'content:read',
  input: z.object({}).strict(),
  output: z.object({ fonts: z.array(SiteFont) }),
  examples: [{ input: {} }],
  handler: async (ctx) => ({ fonts: await ctx.siteFonts.list() }),
});

/**
 * A stand-in for the examples: the first bytes of a WOFF2 file. A real call sends a whole face,
 * which the validator reads to the end before anything is stored.
 */
const EXAMPLE_WOFF2 = 'd09GMgABAAAAAAAA';

export const uploadSiteFont = defineUseCase({
  name: 'site.font.upload',
  kind: 'command',
  description:
    "Add or replace one face of this site's own heading or body font, with the licence that allows self-hosting it on the site's domains. Only for a key the hoster issued for this site; an administrator and a key of the site itself are refused.",
  requires: 'content:write',
  hosterOnly: true,
  // Bounded by eight faces per role, not by a limit of the plan.
  consumes: null,
  input: SiteFontFamilyInput.extend({
    weight: SiteFontWeight,
    style: SiteFontStyle.default('normal'),
    /** The WOFF2 file, base64. */
    bytes: z
      .string()
      .min(1)
      .max(Math.ceil(SITE_FONT_FACE_MAX_BYTES / 3) * 4)
      .regex(/^[A-Za-z0-9+/]*={0,2}$/),
    /**
     * The caller's statement that the licence allows self-hosting on the domains it names. Never
     * assumed: a call without it is refused, as the command refuses without its flag.
     */
    selfHostingAllowed: z.literal(true),
    /** Replace the role's family and every face it had. */
    replaceFamily: z.boolean().default(false),
  }).strict(),
  output: SiteFont,
  examples: [
    {
      input: {
        role: 'heading',
        family: 'Gottak',
        category: 'sans',
        licence: { holder: 'Otterdam', source: 'Foundry', domains: ['example.org'] },
        weight: 700,
        bytes: EXAMPLE_WOFF2,
        selfHostingAllowed: true,
      },
      note: 'bytes is a whole WOFF2 file; this stand-in is refused by the validator.',
    },
  ],
  handler: async (ctx, input) => {
    const { weight, style, bytes: encoded, selfHostingAllowed: _stated, replaceFamily } = input;
    const family = SiteFontFamilyInput.parse({
      role: input.role,
      family: input.family,
      category: input.category,
      licence: input.licence,
    });
    const bytes = base64ToBytes(encoded);
    // Size first, so the validator never reads more than a face may hold.
    if (bytes.length > SITE_FONT_FACE_MAX_BYTES)
      throw new UseCaseError('invalid_input', 'site.font.size');
    try {
      await ctx.brandProcessor.font(bytes);
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('site.brand.'))
        throw new UseCaseError('invalid_input', e.message);
      throw e;
    }
    return ctx.siteFonts.put({
      family,
      weight,
      style,
      bytes,
      sha256: await sha256HexOfBytes(bytes),
      replaceFamily,
      now: ctx.clock.now(),
    });
  },
});

export const deleteSiteFont = defineUseCase({
  name: 'site.font.delete',
  kind: 'command',
  description:
    "Remove one face of this site's own heading or body font, or the whole family when no weight is given; the theme's catalogue font shows again. Only for a key the hoster issued for this site.",
  requires: 'content:write',
  hosterOnly: true,
  input: z
    .object({
      role: SiteFontRole,
      /** One face: its weight and style together. Without them the whole family goes. */
      face: z.object({ weight: SiteFontWeight, style: SiteFontStyle }).strict().optional(),
    })
    .strict(),
  output: z.object({ fonts: z.array(SiteFont) }),
  examples: [{ input: { role: 'heading' } }],
  handler: async (ctx, { role, face }) => {
    if (!(await ctx.siteFonts.remove(role, face ?? null)))
      throw notFound('font', face ? 'that role, weight and style' : 'that role');
    return { fonts: await ctx.siteFonts.list() };
  },
});
