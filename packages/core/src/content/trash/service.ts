// Deleting a page or article (ADR 030): a trash, not an erasure. Delete takes the item
// offline and hides it from every other operation; restore brings it back unpublished, with its
// address if that is still free. The rules are here so the admin, the API and MCP share them.
//
// Rejected: leaving an item live or planned while it is in the trash (a restore would publish
// without anyone choosing that), and hiding the item per use case instead of in the repository
// (one forgotten read would serve deleted content).

import { z } from 'zod';
import { UseCaseError, notFound } from '../../errors.js';
import { localized, pickAny } from '../../i18n/locale.js';
import type { TransactionContext } from '../../ports.js';
import { defineUseCase } from '../../registry.js';
import { exampleId } from '../../util/ids.js';
import { MAX_PAGE_SIZE } from '../../util/page-size.js';
import { firstFreeSlug, slugTaken } from '../address/slugs.js';
import type { ReferenceType } from '../blocks.js';
import { unpublish, withdrawReview } from '../lifecycle.js';
import { ContentItem, ContentType, Slug } from '../model.js';
import type { ItemRecord } from '../ports.js';
import { lockItem, toContentItem } from '../service.js';
import { assertEditionWritable } from '../../mailing/edition-guard.js';
import { holdingAnnouncements } from '../../announcements/hold.js';
import { placingNavigation } from '../../navigation/prefooter.js';
import '../../campaigns/ports.js';
import '../../navigation/ports.js';

const ItemId = z.string().guid();
const IsoDate = z.string().datetime({ offset: true });
const MAX_TRASH_OFFSET = 100_000;
/** How many referring items a refusal looks at: enough to name them, not to count a whole site. */
const REFERRERS_LOOKED_AT = 50;
const REFERRERS_NAMED = 3;

/** The items whose latest or published revision makes this reference. */
export async function referrers(
  ctx: TransactionContext,
  ref: { type: ReferenceType; id: string }
): Promise<ItemRecord[]> {
  const found = new Map<string, ItemRecord>();
  for (const live of [false, true]) {
    const page = await ctx.content.find({ ref, live }, null, REFERRERS_LOOKED_AT);
    for (const { item } of page.rows) found.set(item.id, item);
  }
  return [...found.values()];
}

const titleOf = (item: ItemRecord) => item.title[item.defaultLocale] ?? item.slug;

/**
 * Move one item to the trash, with every check of `content.item.delete`. `leaving` are the items that
 * go in the same transaction: a link from one of those holds nothing back, or pages that link to
 * each other could never go together.
 */
export async function trashItem(
  ctx: TransactionContext,
  itemId: string,
  leaving: ReadonlySet<string> = new Set()
): Promise<{ id: string; deletedAt: string }> {
  // ADR 036 rule 9: navigation before content, shared so deletes do not wait for each other;
  // a navigation save waits, so it cannot add a reference this check has not seen.
  await ctx.navigation.lock('shared');
  const item = await lockItem(ctx, itemId);
  await assertEditionWritable(ctx, item);
  // ADR 033 rule 9: a landing page leaves only after its campaign is archived, so a campaign
  // never points at a page in the trash while it can still take part or show a card.
  const campaign = await ctx.campaigns.byLandingItem(itemId);
  if (campaign && !campaign.archivedAt)
    throw new UseCaseError('conflict', 'this item is the landing page of a campaign', [
      {
        path: 'itemId',
        message: 'content.delete.campaign-landing',
        params: { campaignId: campaign.id },
      },
    ]);
  // The zone the navigation places as pre-footer stays until another one is placed.
  if (item.profile === 'zone' && (await placingNavigation(ctx, itemId)))
    throw new UseCaseError('conflict', 'the navigation places this zone as pre-footer', [
      { path: 'itemId', message: 'content.delete.prefooter' },
    ]);
  const menus = await ctx.navigation.referencingMenus(itemId);
  if (menus.length)
    throw new UseCaseError('conflict', 'a menu links to this item', [
      {
        path: 'itemId',
        message: 'content.delete.in-navigation',
        params: { count: String(menus.length), menus: menus.map((m) => m.name).join(', ') },
      },
    ]);
  // ADR 045 rule 9: a bar that is on and not over leads here; it needs its page until then.
  const bars = await holdingAnnouncements(ctx, item);
  if (bars.length)
    throw new UseCaseError('conflict', 'an announcement bar leads to this item', [
      {
        path: 'itemId',
        message: 'content.delete.announcement',
        params: {
          count: String(bars.length),
          announcements: bars
            .map((bar) => pickAny(bar.text, item.defaultLocale) ?? titleOf(item))
            .join(', '),
        },
      },
    ]);
  const linking = (await referrers(ctx, { type: 'item', id: itemId })).filter(
    (other) => other.id !== itemId && !leaving.has(other.id)
  );
  if (linking.length)
    throw new UseCaseError('conflict', 'other items link to this item', [
      {
        path: 'itemId',
        message: 'content.delete.referenced',
        params: {
          count: String(linking.length),
          titles: linking.slice(0, REFERRERS_NAMED).map(titleOf).join(', '),
        },
      },
    ]);
  const now = ctx.clock.now();
  await ctx.content.save({
    ...item,
    updatedAt: now,
    publication: item.publication.map((s) => withdrawReview(unpublish(s))),
  });
  if (item.profile === 'edition') await ctx.mailEditions.clearSchedule(itemId);
  await ctx.content.trash(itemId, now);
  return { id: itemId, deletedAt: now.toISOString() };
}

export const deleteItem = defineUseCase({
  name: 'content.item.delete',
  kind: 'command',
  description:
    'Move an item to the trash: every locale goes offline, its planning and offers end, and it is gone from every other operation until restored. Fails with conflict while another item, a menu or an announcement bar that is on leads to it, naming them.',
  requires: 'content:publish',
  input: z.object({ itemId: ItemId }).strict(),
  output: z.object({ id: ItemId, deletedAt: IsoDate }),
  examples: [{ input: { itemId: exampleId(0x1) } }],
  handler: (ctx, { itemId }) => trashItem(ctx, itemId),
});

export const restoreItem = defineUseCase({
  name: 'content.item.restore',
  kind: 'command',
  description:
    'Bring an item back from the trash, unpublished. It keeps its slug if that is free; otherwise it gets a free variant and slugChanged is true.',
  requires: 'content:publish',
  input: z.object({ itemId: ItemId }).strict(),
  output: z.object({ item: ContentItem, slugChanged: z.boolean() }),
  examples: [{ input: { itemId: exampleId(0x1) } }],
  async handler(ctx, { itemId }) {
    const item = await ctx.content.lockTrashed(itemId);
    if (!item) throw notFound('item in the trash');
    const slug = await firstFreeSlug(ctx, item.type, item.slug, item.id);
    const now = ctx.clock.now();
    if (!(await ctx.content.restore(itemId, slug, now))) throw slugTaken(item.type, slug);
    return {
      item: toContentItem({ ...item, slug, updatedAt: now }),
      slugChanged: slug !== item.slug,
    };
  },
});

export const listContentTrash = defineUseCase({
  name: 'content.trash.list',
  kind: 'query',
  description: 'List the pages and articles in the trash, most recently deleted first.',
  requires: 'content:publish',
  input: z
    .object({
      offset: z.number().int().min(0).max(MAX_TRASH_OFFSET).optional(),
      limit: z.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
    })
    .strict(),
  output: z.object({
    items: z.array(
      z.object({
        id: ItemId,
        type: ContentType,
        slug: Slug,
        title: localized(z.string()),
        defaultLocale: z.string(),
        deletedAt: IsoDate,
      })
    ),
    total: z.number().int().nonnegative(),
  }),
  examples: [{ input: {} }],
  async handler(ctx, { offset = 0, limit = 50 }) {
    const { rows, total } = await ctx.content.trashed(offset, limit);
    return {
      items: rows.map(({ item, deletedAt }) => ({
        id: item.id,
        type: item.type,
        slug: item.slug,
        title: item.title,
        defaultLocale: item.defaultLocale,
        deletedAt: deletedAt.toISOString(),
      })),
      total,
    };
  },
});
