// What there is to read of a newsletter, for the pages around a signup: its name, its archive and
// its newest edition on the web. Public content only: a list says nothing here that a visitor could
// not find on the site, because its name comes with the address of an answer (`?list=`) and anyone
// can change that. So the name is the title of the published archive page, never the form's or the
// list's own, and what is not published is absent.
// Rejected: a use case for it, a second way to read what `content.published.get` and the overview
// of editions already answer over HTTP and MCP.

import { UseCaseError } from '../../errors.js';
import { getPublished } from '../../content/public.js';
import type { TransactionContext } from '../../ports.js';
import { t } from '../../i18n/index.js';
import { archiveSlugs } from '../archive.js';

export interface NewsletterReading {
  /** The published archive page in this locale. */
  archive: { type: 'page'; slug: string; title: string } | null;
  /** The newest edition that has a page on the site, in the shape `contentPath` takes. */
  latest: {
    type: 'article';
    slug: string;
    title: string;
    archiveSlugs: Record<string, string>;
  } | null;
}

/**
 * Whether an archive still has the title it was made with: then it names no newsletter, and a
 * sentence that would call it by name says whose newsletter it is instead.
 */
export const isDefaultArchiveTitle = (title: string, locale: string) =>
  title === t(locale, 'mail.archive.title');

export async function newsletterReading(
  ctx: TransactionContext,
  list: string,
  locale: string
): Promise<NewsletterReading> {
  const addresses = archiveSlugs(await ctx.mailArchives.forList(list));
  const slug = addresses[locale];
  if (!slug) return { archive: null, latest: null };
  const [edition] = await ctx.content.publishedCards(
    { locale, type: 'article', profile: 'edition', listId: list, order: 'newest' },
    0,
    1
  );
  return {
    archive: await publishedArchive(ctx, slug, list, locale),
    latest: edition
      ? {
          type: 'article',
          slug: edition.slug,
          title: edition.document.title[locale] ?? '',
          archiveSlugs: addresses,
        }
      : null,
  };
}

/** The archive page at `slug`, unless it is not published or another page now has that address. */
async function publishedArchive(
  ctx: TransactionContext,
  slug: string,
  list: string,
  locale: string
): Promise<NewsletterReading['archive']> {
  try {
    const page = await getPublished.handler(ctx, { type: 'page', slug, locale });
    return page.archiveList === list ? { type: 'page', slug, title: page.title } : null;
  } catch (error) {
    if (error instanceof UseCaseError && error.code === 'not_found') return null;
    throw error;
  }
}
