// Resolve the employer and the closing day when serving the pinned revision. This keeps both
// register edits and midnight changes visible without rewriting a page.
import { z } from 'zod';
import type { TransactionContext } from '../../ports.js';
import { localDate } from '../../util/time-zone.js';
import { SUPPORTED_CURRENCIES } from '../../money/model.js';
import type { ContentDocument } from '../model.js';
import { VacancyDetails } from '../vacancy/details.js';

export const PublishedVacancy = VacancyDetails.omit({
  organisationId: true,
  location: true,
  salaryNote: true,
}).extend({
  location: z.string().nullable(),
  salaryNote: z.string().nullable(),
  closed: z.boolean(),
  employer: z
    .object({ name: z.string(), website: z.string().nullable(), imageId: z.string().nullable() })
    .nullable(),
  currency: z.string(),
  datePosted: z.string(),
  timeZone: z.string(),
});

export async function publishedVacancy(
  ctx: TransactionContext,
  doc: ContentDocument,
  locale: string,
  timeZone: string,
  posted: Date
) {
  if (doc.type !== 'page' || doc.profile !== 'vacancy') return null;
  const { organisationId, location, salaryNote, ...fields } = doc.vacancy ?? {};
  const org = organisationId ? await ctx.authors.get(organisationId) : null;
  const closed = Boolean(fields.closesOn && fields.closesOn < localDate(ctx.clock.now(), timeZone));
  return {
    ...fields,
    closed,
    ...(closed ? { apply: undefined } : {}),
    timeZone,
    datePosted: posted.toISOString(),
    employer:
      org?.kind === 'organisation'
        ? {
            name: org.name,
            website: org.links.find((link) => link.kind === 'website')?.url ?? null,
            imageId: org.imageId ?? null,
          }
        : null,
    location: location?.[locale] ?? null,
    salaryNote: salaryNote?.[locale] ?? null,
    currency: SUPPORTED_CURRENCIES[0]!,
  };
}
