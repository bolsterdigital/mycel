// The vacancy source supplies its own filter options. The form only needs named selects,
// labels and a count, so another source can use the same renderer.
// Rejected: reading query parameters in the form, before the site validates the values.
import {
  VACANCY_CONTRACTS,
  VACANCY_EDUCATION_LEVELS,
  VACANCY_FILTER_KEYS,
  VACANCY_HOURS_BANDS,
  type Overview,
  type VacancyFilterSelection,
} from '@mycel/core';
import { fill, plural, ui } from '../../i18n/index.js';

export function readVacancyFilters(query: URLSearchParams): VacancyFilterSelection {
  const selection: VacancyFilterSelection = {};
  for (const key of VACANCY_FILTER_KEYS) {
    const value = query.get(key);
    if (value && value.length <= 80) selection[key] = value;
  }
  return selection;
}

export function overviewQuery(selection: VacancyFilterSelection, query = new URLSearchParams()) {
  const canonical = new URLSearchParams(query);
  for (const key of VACANCY_FILTER_KEYS) canonical.delete(key);
  for (const key of VACANCY_FILTER_KEYS) {
    const value = selection[key];
    if (value) canonical.set(key, value);
  }
  return canonical;
}

interface FilterOption {
  value: string;
  label: string;
}

export interface RenderOverviewFilters {
  action: string;
  selection: VacancyFilterSelection;
  fields: { name: string; label: string; selected: string; options: FilterOption[] }[];
  legend: string;
  any: string;
  apply: string;
  clear: string;
  active: boolean;
  results: string;
}

export function renderOverviewFilters(
  { facets, selection, total }: NonNullable<Overview['filters']>,
  action: string,
  locale: string,
  defaultLocale: string
): RenderOverviewFilters {
  const t = ui(locale);
  const localize = (rows: typeof facets.sectors) =>
    rows.flatMap(({ key, label }) => {
      const text = label[locale] ?? label[defaultLocale];
      return text ? [{ value: key, label: text }] : [];
    });
  const dimensions = {
    sector: { label: t('vacancy.sector'), options: localize(facets.sectors) },
    region: { label: t('vacancy.region'), options: localize(facets.regions) },
    contract: {
      label: t('vacancy.contract'),
      options: VACANCY_CONTRACTS.map((value) => ({ value, label: t(`vacancy.${value}`) })),
    },
    hours: {
      label: t('vacancy.hours'),
      options: Object.entries(VACANCY_HOURS_BANDS).map(([value, [min, max]]) => ({
        value,
        label: fill(t('block.overview.filters.hoursBand'), { min, max }),
      })),
    },
    education: {
      label: t('vacancy.education'),
      options: VACANCY_EDUCATION_LEVELS.map((value) => ({ value, label: t(`vacancy.${value}`) })),
    },
  };
  return {
    action,
    selection,
    fields: VACANCY_FILTER_KEYS.flatMap((name) =>
      dimensions[name].options.length
        ? [{ name, ...dimensions[name], selected: selection[name] ?? '' }]
        : []
    ),
    legend: t('block.overview.filters.legend'),
    any: t('block.overview.filters.any'),
    apply: t('block.overview.filters.apply'),
    clear: t('block.overview.filters.clear'),
    active: Object.keys(selection).length > 0,
    results: plural(t, 'block.overview.filters.results', total, {
      n: new Intl.NumberFormat(locale).format(total),
    }),
  };
}
