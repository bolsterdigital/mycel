// The same bands and selected values drive the form and both repositories. A vacancy's
// hour range can span bands, so a filter matches any offered hours within its band.
// Rejected: classifying by the maximum, which hides ranges crossing a band.
import { z } from 'zod';
import { VacancyDetails, type VacancyFacets } from './details.js';

export const VACANCY_HOURS_BANDS = {
  '1-23': [1, 23],
  '24-35': [24, 35],
  '36-60': [36, 60],
} as const;

export const VacancyFilterSelection = z
  .object({
    sector: z.string().max(80).optional(),
    region: z.string().max(80).optional(),
    contract: z.string().max(80).optional(),
    hours: z.string().max(80).optional(),
    education: z.string().max(80).optional(),
  })
  .strict();
export type VacancyFilterSelection = z.infer<typeof VacancyFilterSelection>;

export const VACANCY_FILTER_KEYS = VacancyFilterSelection.keyof().options;
export const VACANCY_CONTRACTS = VacancyDetails.shape.contract.unwrap().options;
export const VACANCY_EDUCATION_LEVELS = VacancyDetails.shape.education.unwrap().options;

export function resolveVacancyFilters(
  facets: VacancyFacets,
  requested: VacancyFilterSelection
): VacancyFilterSelection {
  const values: Record<(typeof VACANCY_FILTER_KEYS)[number], readonly string[]> = {
    sector: facets.sectors.map(({ key }) => key),
    region: facets.regions.map(({ key }) => key),
    contract: VACANCY_CONTRACTS,
    hours: Object.keys(VACANCY_HOURS_BANDS),
    education: VACANCY_EDUCATION_LEVELS,
  };
  const selection: VacancyFilterSelection = {};
  for (const key of VACANCY_FILTER_KEYS) {
    const value = requested[key];
    if (value !== undefined && values[key].includes(value)) selection[key] = value;
  }
  return selection;
}

export function vacancyHoursBand(key: string | undefined) {
  return key && Object.hasOwn(VACANCY_HOURS_BANDS, key)
    ? VACANCY_HOURS_BANDS[key as keyof typeof VACANCY_HOURS_BANDS]
    : undefined;
}

export function matchesVacancyFilters(
  vacancy: z.infer<typeof VacancyDetails> | undefined,
  selection: VacancyFilterSelection
): boolean {
  const band = vacancyHoursBand(selection.hours);
  const min = vacancy?.hours?.min ?? vacancy?.hours?.max;
  const max = vacancy?.hours?.max ?? vacancy?.hours?.min;
  return (
    (!selection.sector || Boolean(vacancy?.sectors?.includes(selection.sector))) &&
    (!selection.region || selection.region === vacancy?.region) &&
    (!selection.contract || selection.contract === vacancy?.contract) &&
    (!selection.education || selection.education === vacancy?.education) &&
    (!band || (min !== undefined && max !== undefined && min <= band[1] && max >= band[0]))
  );
}
