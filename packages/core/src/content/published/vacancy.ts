// Resolve the employer and the closing day when serving the pinned revision. This keeps both
// register edits and midnight changes visible without rewriting a page.
import { z } from 'zod';
import type { TransactionContext } from '../../ports.js';
import { localDate } from '../../util/time-zone.js';
import { SUPPORTED_CURRENCIES } from '../../money/model.js';
import type { ContentDocument } from '../model.js';
import { VacancyDetails } from '../vacancy/details.js';

export const PublishedVacancy = VacancyDetails.omit({
  sectors: true,
  region: true,
  organisationId: true,
  location: true,
  salaryNote: true,
}).extend({
  sectors: z.array(z.string()).optional(),
  region: z.string().optional(),
  related: z.array(z.object({ slug: z.string(), title: z.string() })).optional(),
  location: z.string().nullable(),
  salaryNote: z.string().nullable(),
  closed: z.boolean(),
  employer: z
    .object({
      name: z.string(),
      bio: z.string().optional(),
      website: z.string().nullable(),
      imageId: z.string().nullable(),
    })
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
  posted: Date,
  itemId?: string
) {
  if (doc.type !== 'page' || doc.profile !== 'vacancy') return null;
  const { organisationId, location, salaryNote, sectors, region, ...fields } = doc.vacancy ?? {};
  const org = organisationId ? await ctx.authors.get(organisationId) : null;
  const closed = Boolean(fields.closesOn && fields.closesOn < localDate(ctx.clock.now(), timeZone));
  const facets =
    sectors?.length || region ? (await ctx.siteSettings.general()).value.vacancyFacets : undefined;
  const label = (rows: NonNullable<typeof facets>['sectors'] | undefined, key: string) => {
    const labels = rows?.find((row) => row.key === key)?.label;
    return labels?.[locale] ?? labels?.[doc.defaultLocale];
  };
  const related =
    org?.kind === 'organisation' && itemId
      ? await ctx.content.publishedCards(
          {
            locale,
            order: 'newest',
            profile: 'vacancy',
            exclude: [itemId],
            vacancies: {
              state: 'open',
              today: localDate(ctx.clock.now(), timeZone),
              organisationId: org.id,
            },
          },
          0,
          3
        )
      : [];
  return {
    ...fields,
    sectors: sectors?.flatMap((key) => label(facets?.sectors, key) ?? []),
    region: region ? label(facets?.regions, region) : undefined,
    related: related.map((row) => ({
      slug: row.slug,
      title: row.document.title[locale] ?? row.slug,
    })),
    closed,
    ...(closed ? { apply: undefined } : {}),
    timeZone,
    datePosted: posted.toISOString(),
    employer:
      org?.kind === 'organisation'
        ? {
            name: org.name,
            bio: org.bio?.[locale] ?? org.bio?.[doc.defaultLocale],
            website: org.links.find((link) => link.kind === 'website')?.url ?? null,
            imageId: org.imageId ?? null,
          }
        : null,
    location: location?.[locale] ?? null,
    salaryNote: salaryNote?.[locale] ?? null,
    currency: SUPPORTED_CURRENCIES[0]!,
  };
}
