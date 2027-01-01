// A list remains a consent scope. Its archive reserves an address per locale even when the
// editable archive page is in the trash. Rejected: deriving the address from a form's title
// or from a page that an editor can rename or remove after an edition has been mailed.
import { z } from 'zod';
import { Locale } from '../i18n/locale.js';
import { defineUseCase } from '../registry.js';
import type { TransactionContext } from '../ports.js';
import type { FormDefinition } from '../forms/model.js';
import type { Principal } from '../principal.js';
import { entitled, requireEntitled } from '../entitlements/guards.js';
import { t } from '../i18n/index.js';
import { UseCaseError } from '../errors.js';
import {
  ContentDocumentInput,
  Slug,
  isReservedPageSlug,
  type ContentDocument,
} from '../content/model.js';
import type { ItemRecord } from '../content/ports.js';
import { firstFreeSlug, slugHeld, slugTaken } from '../content/address/slugs.js';
import { assertReferences, finalize, insertDraft } from '../content/service.js';
import { statusOf } from '../content/lifecycle.js';
import type { MailArchive } from './ports.js';
import './ports.js';

export const ArchiveAddresses = z.record(Locale, Slug);

const archiveFeatures = ['mailing.enabled', 'blocks.signup-form', 'blocks.overview'] as const;

/** An explicit request for a new newsletter list must report a disabled feature. */
export function requireArchiveEntitlements(principal: Principal): void {
  for (const feature of archiveFeatures) requireEntitled(principal, feature);
}

// A list root serves both a page and nested edition paths; the latter cannot shadow the site's
// specialised people, giving or unsubscribe routes even if the single page slug was free.
const otherRoots = new Set(['index', 'people', 'donation', 'my-giving', 'unsubscribe']);
const reservedArchive = (slug: string) => isReservedPageSlug(slug) || otherRoots.has(slug);

export const getArchive = defineUseCase({
  name: 'mailing.archive.get',
  kind: 'query',
  requires: 'content:read',
  description:
    'Read the reserved addresses of a newsletter list and the editable archive page, if it still exists.',
  input: z.object({ list: Slug }).strict(),
  output: z.object({ addresses: ArchiveAddresses, pageId: z.string().guid().nullable() }),
  examples: [{ input: { list: 'news' } }],
  async handler(ctx, { list }) {
    const rows = await ctx.mailArchives.forList(list);
    const page = await activeArchivePage(ctx, rows, (await ctx.mailArchives.site()).defaultLocale);
    return { addresses: archiveSlugs(rows), pageId: page?.id ?? null };
  },
});

export const archiveSlugs = (rows: readonly MailArchive[]) =>
  Object.fromEntries(rows.map(({ locale, slug }) => [locale, slug]));

/** Reserves the address once, before a web edition is rendered and its mail stored. */
export async function ensureArchiveAddresses(
  ctx: TransactionContext,
  list: string,
  extraLocales: readonly string[] = [],
  requested: Record<string, string> = {}
) {
  await ctx.mailArchives.lock();
  const site = await ctx.mailArchives.site();
  const rows = await ctx.mailArchives.forList(list);
  if (new Set(Object.values(requested)).size !== Object.keys(requested).length)
    throw new UseCaseError('conflict', 'archive addresses must be unique');
  for (const [locale, slug] of Object.entries(requested)) {
    if (!site.locales.includes(locale) || reservedArchive(slug))
      throw new UseCaseError('invalid_input', 'invalid archive address');
    const existing = rows.find((row) => row.locale === locale);
    if (existing ? existing.slug !== slug : await slugHeld(ctx, 'page', slug))
      throw slugTaken('page', slug);
  }
  for (const locale of new Set([...Object.keys(requested), ...site.locales, ...extraLocales])) {
    if (rows.some((row) => row.locale === locale)) continue;
    const slug =
      requested[locale] ?? (await firstFreeSlug(ctx, 'page', t(locale, 'mail.archive.slug')));
    const row = { list, locale, slug, pageId: rows[0]?.pageId ?? null };
    if (!(await ctx.mailArchives.insert(row)))
      throw new UseCaseError('conflict', 'archive address taken');
    rows.push(row);
  }
  return rows;
}

/** The first signup form for a new consent scope creates one ordinary multilingual draft. */
export async function ensureArchivePage(
  ctx: TransactionContext,
  form: FormDefinition,
  requested: Record<string, string> = {}
) {
  // Ordinary form edits are allowed even when the automatic archive cannot be created.
  if (
    form.kind !== 'signup' ||
    !archiveFeatures.every((feature) => entitled(ctx.principal, feature))
  )
    return;
  const rows = await ensureArchiveAddresses(ctx, form.list, [], requested);
  if (rows.some((row) => row.pageId)) return;
  const { defaultLocale, locales } = await ctx.mailArchives.site();
  const slug = rows.find((row) => row.locale === defaultLocale)!.slug;
  // The address is already held for this list; the page insert itself still checks uniqueness.
  const input = ContentDocumentInput.parse({
    type: 'page',
    defaultLocale,
    locales,
    title: Object.fromEntries(
      locales.map((locale) => [locale, form.name?.[locale] ?? t(locale, 'mail.archive.title')])
    ),
    seo: {
      description: Object.fromEntries(
        locales.map((locale) => [locale, t(locale, 'mail.archive.description')])
      ),
    },
    blocks: [
      { type: 'signup-form', version: 1, props: { formId: form.id } },
      {
        type: 'overview',
        version: 1,
        props: {
          source: 'edition',
          listId: form.list,
          archive: true,
          limit: '12',
          layout: 'list',
          width: 'content',
        },
      },
    ],
  });
  const doc = finalize(ctx, input, input.blocks);
  await assertReferences(ctx, doc);
  const { item } = await insertDraft(ctx, slug, doc, () => slugTaken('page', slug));
  await ctx.mailArchives.setPage(form.list, item.id);
}

export async function listSignupForm(ctx: TransactionContext, list: string) {
  for (const form of await ctx.forms.list())
    if (form.kind === 'signup' && form.list === list && !(await ctx.campaigns.byForm(form.id)))
      return form;
  return null;
}

/** An archive page can be renamed, unpublished or removed like any other page. */
export async function activeArchivePage(
  ctx: TransactionContext,
  rows: MailArchive[],
  locale: string
) {
  const id = rows.find((row) => row.locale === locale)?.pageId;
  const page = id ? await ctx.content.get(id) : null;
  if (!page || page.slug !== rows.find((row) => row.locale === page.defaultLocale)?.slug)
    return null;
  return page;
}

export async function publishedArchivePage(
  ctx: TransactionContext,
  rows: MailArchive[],
  locale: string
) {
  const page = await activeArchivePage(ctx, rows, locale);
  return page &&
    page.publication.some((state) => state.locale === locale && statusOf(state) === 'published')
    ? page
    : null;
}

/** An edition stays with the list it was sent to, even after a web correction. */
export async function editionArchiveList(
  ctx: TransactionContext,
  itemId: string,
  doc: ContentDocument
) {
  if (doc.type !== 'article' || doc.profile !== 'edition') return undefined;
  return (await ctx.mailEditions.forItem(itemId))[0]?.list ?? doc.delivery.email?.listId;
}

export async function itemArchiveSlugs(
  ctx: TransactionContext,
  item: Pick<ItemRecord, 'id' | 'type' | 'slug' | 'defaultLocale'>,
  doc: ContentDocument
) {
  if (doc.type === 'article' && doc.profile === 'edition') {
    const list = await editionArchiveList(ctx, item.id, doc);
    if (list) return archiveSlugs(await ctx.mailArchives.forList(list));
  }
  if (item.type === 'page') {
    const rows = await ctx.mailArchives.forPage(item.id);
    if (rows.some((row) => row.locale === item.defaultLocale && row.slug === item.slug))
      return archiveSlugs(rows);
  }
  return undefined;
}
