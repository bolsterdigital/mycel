// A vacancy's metadata belongs to the revision so a scheduled page publishes the exact offer
// the editor approved. The closing date is a site-local calendar day, inclusive.
import { z } from 'zod';
import { localized } from '../../i18n/locale.js';

const hours = z.number().int().min(1).max(60);
const amount = z.number().int().nonnegative();
const ordered = ({ min, max }: { min?: number | undefined; max?: number | undefined }) =>
  min === undefined || max === undefined || min <= max;

export const VacancyFacetKey = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  .max(80);
const facet = z
  .object({ key: VacancyFacetKey, label: localized(z.string().trim().min(1).max(160)) })
  .strict();
const facetList = z
  .array(facet)
  .max(100)
  .refine((rows) => new Set(rows.map((row) => row.key)).size === rows.length);
export const VacancyFacets = z.object({ sectors: facetList, regions: facetList }).strict();
export type VacancyFacets = z.infer<typeof VacancyFacets>;

export const VacancyDetails = z
  .object({
    sectors: z
      .array(VacancyFacetKey)
      .max(3)
      .refine((keys) => new Set(keys).size === keys.length)
      .optional(),
    region: VacancyFacetKey.optional(),
    education: z.enum(['none', 'mbo', 'hbo', 'wo']).optional(),
    closesOn: z.iso.date().optional(),
    contract: z
      .enum(['permanent', 'fixed-term', 'freelance', 'internship', 'volunteer'])
      .optional(),
    hours: z
      .object({ min: hours.optional(), max: hours.optional() })
      .strict()
      .refine(ordered, 'content.vacancy.range')
      .optional(),
    location: localized(z.string().trim().min(1).max(500)).optional(),
    country: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .optional(),
    workplace: z.enum(['onsite', 'hybrid', 'remote']).optional(),
    salary: z
      .object({
        min: amount.optional(),
        max: amount.optional(),
        period: z.enum(['month', 'year', 'hour']),
      })
      .strict()
      .refine(ordered, 'content.vacancy.range')
      .optional(),
    salaryNote: localized(z.string().trim().min(1).max(500)).optional(),
    apply: z
      .union([
        z.object({ url: z.url({ protocol: /^https$/ }).max(2048) }).strict(),
        z.object({ email: z.email().max(254) }).strict(),
      ])
      .optional(),
    organisationId: z.uuid().optional(),
  })
  .strict();
