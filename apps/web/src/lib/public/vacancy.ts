// The HTML facts and markdown use the same localised labels and range formatting. The JSON-LD
// carries the underlying numbers and dates, so crawlers never need to parse display strings.
import type { Overview, PublishedItem } from '@mycel/core';
import { ui } from '../../i18n/index.js';
import { zonedIso } from './structured-data.js';
type Vacancy = NonNullable<PublishedItem['vacancy']>;

function range(
  locale: string,
  bounds: { min?: number | undefined; max?: number | undefined },
  format: (n: number) => string
) {
  const t = ui(locale);
  const { min, max } = bounds;
  if (min !== undefined && max !== undefined)
    return min === max ? format(min) : `${format(min)}–${format(max)}`;
  if (min !== undefined) return `${t('vacancy.from')} ${format(min)}`;
  if (max !== undefined) return `${t('vacancy.upTo')} ${format(max)}`;
  return '';
}

export function vacancyCardText(
  v: NonNullable<Overview['entries'][number]['vacancy']>,
  site: string | undefined,
  locale: string
) {
  const t = ui(locale);
  const hours = v.hours && range(locale, v.hours, new Intl.NumberFormat(locale).format);
  const deadline = v.closesOn
    ? t('vacancy.closesOn') +
      ' ' +
      new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(
        new Date(v.closesOn)
      )
    : t('vacancy.ongoing');
  return [v.employer ?? site, v.location, hours && t('vacancy.hours') + ': ' + hours, deadline]
    .filter(Boolean)
    .join(' · ');
}

export function vacancyFacts(v: Vacancy, site: string, locale: string) {
  const t = ui(locale);
  const number = new Intl.NumberFormat(locale);
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency: v.currency });
  const date = (d: Date) =>
    new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(d);
  const deadline = v.closesOn ? new Date(v.closesOn + 'T00:00:00Z') : null;
  if (deadline && v.closed) deadline.setUTCDate(deadline.getUTCDate() + 1);
  const facts = [
    { term: t('vacancy.organisationId'), value: v.employer?.name ?? site },
    { term: t('vacancy.sector'), value: v.sectors?.join(', ') },
    { term: t('vacancy.region'), value: v.region },
    { term: t('vacancy.education'), value: v.education && t(`vacancy.${v.education}`) },
    { term: t('vacancy.location'), value: [v.location, v.country].filter(Boolean).join(', ') },
    { term: t('vacancy.workplace'), value: v.workplace && t(`vacancy.${v.workplace}`) },
    { term: t('vacancy.hours'), value: v.hours && range(locale, v.hours, number.format) },
    { term: t('vacancy.contract'), value: v.contract && t(`vacancy.${v.contract}`) },
    {
      term: t('vacancy.salary'),
      value: [
        v.salary && range(locale, v.salary, (minor) => money.format(minor / 100)),
        v.salary && t(`vacancy.${v.salary.period}`),
        v.salaryNote,
      ]
        .filter(Boolean)
        .join(' '),
    },
    {
      term: t(v.closed ? 'vacancy.closed' : 'vacancy.closesOn'),
      value: deadline ? date(deadline) : t('vacancy.ongoing'),
    },
  ].flatMap((f) => (f.value ? [{ term: f.term, value: f.value }] : []));
  return {
    facts,
    action:
      v.apply && !v.closed
        ? {
            label: t('vacancy.apply'),
            href: 'url' in v.apply ? v.apply.url : 'mailto:' + v.apply.email,
          }
        : null,
  };
}

export function jobPosting(
  item: PublishedItem,
  site: string,
  canonical: string,
  logo: string | null
) {
  const v = item.vacancy;
  if (!v || v.closed || item.access !== 'public' || item.seo.noindex) return null;
  const types = [];
  if (v.hours?.min !== undefined || v.hours?.max !== undefined)
    types.push((v.hours.min ?? v.hours.max!) >= 36 ? 'FULL_TIME' : 'PART_TIME');
  if (v.contract && v.contract !== 'permanent')
    types.push(
      {
        'fixed-term': 'TEMPORARY',
        freelance: 'CONTRACTOR',
        internship: 'INTERN',
        volunteer: 'VOLUNTEER',
      }[v.contract]
    );
  return {
    '@context': 'https://schema.org',
    '@type': 'JobPosting',
    url: canonical,
    title: item.title,
    description: item.lead ?? item.effective.summary.text ?? undefined,
    datePosted: v.datePosted,
    validThrough: v.closesOn
      ? zonedIso(v.closesOn + 'T23:59', v.timeZone).replace(':59:00', ':59:59')
      : undefined,
    employmentType: types.length ? types : undefined,
    hiringOrganization: {
      '@type': 'Organization',
      name: v.employer?.name ?? site,
      sameAs: v.employer?.website ?? undefined,
      logo: logo ?? undefined,
    },
    jobLocation:
      v.workplace !== 'remote' && (v.location || v.country)
        ? {
            '@type': 'Place',
            address: {
              '@type': 'PostalAddress',
              addressLocality: v.location ?? undefined,
              addressCountry: v.country,
            },
          }
        : undefined,
    jobLocationType: v.workplace === 'remote' ? 'TELECOMMUTE' : undefined,
    applicantLocationRequirements:
      v.workplace === 'remote' && v.country ? { '@type': 'Country', name: v.country } : undefined,
    baseSalary: v.salary
      ? {
          '@type': 'MonetaryAmount',
          currency: v.currency,
          value: {
            '@type': 'QuantitativeValue',
            unitText: v.salary.period.toUpperCase(),
            minValue: v.salary.min === undefined ? undefined : v.salary.min / 100,
            maxValue: v.salary.max === undefined ? undefined : v.salary.max / 100,
          },
        }
      : undefined,
  };
}
