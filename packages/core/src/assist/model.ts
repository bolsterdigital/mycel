// The worker and fronts share one bounded, content-free view of a suggestion. The actual result
// stays in a tenant-owned row until an editor accepts or retention removes it.

import { z } from 'zod';

/** A pending proposal older than this has timed out; it also bounds the pending throttle. */
export const PENDING_TIMEOUT_MS = 600_000;

/**
 * The name of the face detector that ships in the image. A site's consent rests on this exact
 * text, so it never changes with a language: a screen words it (`processorName` in apps/web).
 */
export const OWN_DETECTOR = 'YuNet (on this server)';

export const AltResult = z
  .object({
    alt: z
      .string()
      .trim()
      .min(1)
      .max(250)
      .regex(/^[^\r\n]+$/),
  })
  .strict();

/**
 * A lead proposal: one trimmed paragraph without line breaks or markup. The schema checks
 * the form, never the facts; the editor judges whether it is true to the text.
 */
export const LeadResult = z
  .object({
    lead: z
      .string()
      .trim()
      .min(1)
      .max(1000)
      .regex(/^[^\r\n<>`]+$/)
      .refine((v) => !/\*\*|__|\]\(/.test(v)),
  })
  .strict();

/**
 * A headline proposal: one trimmed line of at most 200 characters, the article title's own bound,
 * without markup. Like the lead, the schema checks the form and the editor checks the facts.
 */
export const HeadlineResult = z
  .object({
    headline: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .regex(/^[^\r\n<>`]+$/)
      .refine((v) => !/\*\*|__|\]\(/.test(v)),
  })
  .strict();

/**
 * A section proposal: one id. The schema checks the form; the worker and acceptance check that
 * it is one of the offered sections, so the model can never name a new or another site's section.
 */
export const SectionResult = z.object({ sectionId: z.string().guid() }).strict();

export const SettingsView = z.object({
  enabled: z.boolean(),
  allowRestricted: z.boolean(),
  consentedProvider: z.string().nullable(),
  consentedBy: z.string().nullable(),
  consentedAt: z.string().datetime({ offset: true }).nullable(),
  provider: z.string().nullable(),
  /** The processor that looks at images: what is configured, and what the site consented to. */
  vision: z.object({
    provider: z.string().nullable(),
    consentedProvider: z.string().nullable(),
    consentedBy: z.string().nullable(),
    consentedAt: z.string().datetime({ offset: true }).nullable(),
  }),
});

export const SuggestionView = z.object({
  id: z.string().guid(),
  /** The item and revision it is for; null when it is for a person. */
  itemId: z.string().guid().nullable(),
  baseRevisionId: z.string().guid().nullable(),
  personId: z.string().guid().nullable(),
  task: z.enum(['alt', 'translate', 'lead', 'headline', 'section', 'framing']),
  blockId: z.string(),
  sourceBlockIds: z.array(z.string()),
  locale: z.string(),
  status: z.enum(['pending', 'ready', 'failed', 'accepted', 'dismissed']),
  value: z.string().nullable(),
  failure: z.enum(['unavailable', 'timeout', 'rejected', 'invalid-output']).nullable(),
  provider: z.string(),
  model: z.string().nullable(),
  createdAt: z.string().datetime({ offset: true }),
  updatedAt: z.string().datetime({ offset: true }),
});
