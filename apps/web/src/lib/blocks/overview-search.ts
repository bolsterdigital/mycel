// The search of a newsletter's archive (ADR 043 rule 2): one field above the list of editions, a
// GET form like the site search, so a question is an address that the back button keeps. Only the
// first archive of editions on a page takes the question; `?q=` can name no second one.
// Nothing stands there while there is no second edition to tell apart.
// Rejected: a link to the site search (it finds the whole site and orders by another date).
import { MAX_SEARCH_QUERY, type Block, type BlockProps, type Overview } from '@mycel/core';
import { fill, plural, ui } from '../../i18n/index.js';

export interface RenderOverviewSearch {
  action: string;
  question: string;
  maxlength: number;
  label: string;
  submit: string;
  /** How many editions answer the question, or that none does; null without a question. */
  results: string | null;
  /** The way back to every edition. */
  all: string;
}

/** The overview block that takes `?q=`, or null on a page without an archive of editions. */
export const searchedOverview = (blocks: readonly Block[]): string | null =>
  blocks.find(
    (b) =>
      b.type === 'overview' && b.props.source === 'edition' && b.props.archive && !b.props.resolved
  )?.id ?? null;

/** The query of page `n` of the archive, which keeps the question. */
export const archivePaging = (question: string | undefined, n: number) =>
  new URLSearchParams({ ...(question ? { q: question } : {}), ...(n > 1 ? { p: String(n) } : {}) });

/**
 * What a list of editions shows beside its entries: their introductions in the compact layout,
 * and the search when this is the block that takes the question (`action`, the page's own path).
 */
export function editionList(
  { source, layout }: BlockProps<'overview'>,
  list: Overview,
  page: number,
  action: string | undefined,
  locale: string
): { search?: RenderOverviewSearch; introductions?: true } {
  const search = action === undefined ? null : renderOverviewSearch(list, page, action, locale);
  return {
    ...(search ? { search } : {}),
    ...(source === 'edition' && layout === 'list' ? { introductions: true } : {}),
  };
}

function renderOverviewSearch(
  list: Overview,
  page: number,
  action: string,
  locale: string
): RenderOverviewSearch | null {
  if (!list.search && page === 1 && list.entries.length < 2) return null;
  const t = ui(locale);
  const { question = '', total = 0 } = list.search ?? {};
  const found = { n: new Intl.NumberFormat(locale).format(total), q: question };
  return {
    action,
    question,
    maxlength: MAX_SEARCH_QUERY,
    label: t('public.edition.search'),
    submit: t('public.search.submit'),
    results: !question
      ? null
      : total
        ? plural(t, 'public.edition.search.count', total, found)
        : fill(t('public.edition.search.none'), { q: question }),
    all: t('public.edition.all'),
  };
}
