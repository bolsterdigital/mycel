// Where an item's address comes from (editor trial P185-79: "Dit is de titel (/page-16e5...)").
// An item created without a title of its own gets a start slug, `<type>-<uuid>`, that only holds
// the place; until any locale has been published once, the first save that gives it a title moves
// the slug to that title, and from then on the slug stays. Core owns the start value, so HTTP, MCP
// and the admin share one rule and the pattern is not a convention two packages have to agree on.
//
// Rejected: an explicit `slug_follows_title` column. It says nothing the value does not already
// say, and costs a migration, an export rule and a second thing to keep in step with the slug.
// Rejected too: following whenever the slug equals what the previous title would give (Ghost's
// rule). That also moves a slug an editor typed in that happens to match the title, and the item
// rule is that a self-chosen address is never overwritten.
import { UseCaseError } from '../../errors.js';
import type { TransactionContext } from '../../ports.js';
import {
  type ContentDocument,
  type ContentDocumentInput,
  type ContentType,
  isReservedPageSlug,
  slugFromTitle,
} from '../model.js';
import type { ItemRecord } from '../ports.js';

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const START = new RegExp(`^(page|article)-${UUID}$`);

/** The placeholder slug of an item that has no title of its own yet; `id` is a fresh uuid. */
export function startSlug(type: ContentType, id: string): string {
  return `${type}-${id.toLowerCase()}`;
}

/** Whether `slug` is still the placeholder `startSlug` gave an item of `type`. */
export function isStartSlug(type: ContentType, slug: string): boolean {
  return START.exec(slug)?.[1] === type;
}

/** The `detail` an API or MCP client reads: "an article", not "a article". */
export const slugTaken = (type: ContentType, slug: string) =>
  new UseCaseError(
    'conflict',
    `${type === 'article' ? 'an article' : 'a page'} with slug "${slug}" already exists`,
    [{ path: 'slug', message: 'content.slug.taken' }]
  );

/**
 * Whether `slug` of `type` is in use for an item other than `itemId`: an item's address, or an old
 * address that forwards to another item (0062), so a new item cannot take over a link readers
 * still follow. The unique key on the item still decides a race between two items; a race with a
 * rename that is turning the slug into an old address is not covered (notes for later).
 */
export async function slugHeld(
  ctx: TransactionContext,
  type: ContentType,
  slug: string,
  itemId?: string
): Promise<boolean> {
  if (type === 'page') {
    await ctx.mailArchives.lock();
    const archive = await ctx.mailArchives.bySlug(slug);
    if (archive && archive.pageId !== itemId) return true;
  }
  const holder = await ctx.content.findBySlug(type, slug);
  if (holder && holder.id !== itemId) return true;
  const forwards = await ctx.content.redirectOf(type, slug);
  return forwards !== null && forwards !== itemId;
}

const titleOf = (document: Pick<ContentDocumentInput, 'title' | 'defaultLocale'>): string =>
  document.title[document.defaultLocale] ?? Object.values(document.title)[0] ?? '';

/**
 * The slug of a new item that gave none: its title in the default locale as a slug, with `-2`,
 * `-3` and so on when that is taken or reserved. A title with nothing usable falls back to the
 * type name.
 */
export async function freeSlug(
  ctx: TransactionContext,
  document: Pick<ContentDocumentInput, 'type' | 'title' | 'defaultLocale'>
): Promise<string> {
  return firstFreeSlug(ctx, document.type, slugFromTitle(titleOf(document)) || document.type);
}

/** `stem` itself when it is free and allowed, else its first free `-2`, `-3` and so on. */
export async function firstFreeSlug(
  ctx: TransactionContext,
  type: ContentType,
  stem: string,
  itemId?: string
): Promise<string> {
  for (let n = 1; n <= 100; n++) {
    const suffix = n === 1 ? '' : `-${n}`;
    const slug = `${stem.slice(0, 63 - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (type === 'page' && isReservedPageSlug(slug)) continue;
    if (!(await slugHeld(ctx, type, slug, itemId))) return slug;
  }
  throw new UseCaseError('conflict', `no free slug for "${stem}"`);
}

/**
 * The slug `item` moves to when `next` replaces `previous`, or null when it stays. It moves only
 * while it is the start slug, no locale has ever been published (the rule of `content.slug.update`)
 * and the title in the default locale changed into one that gives a slug. A save that keeps the
 * stand-in title, or a title of only punctuation, leaves the start slug, so a later title still
 * counts.
 */
export async function slugFollowingTitle(
  ctx: TransactionContext,
  item: ItemRecord,
  previous: ContentDocument,
  next: ContentDocument
): Promise<string | null> {
  if (!isStartSlug(item.type, item.slug)) return null;
  if (item.publication.some((s) => s.firstPublishedAt)) return null;
  const title = titleOf(next);
  if (title === titleOf(previous) || !slugFromTitle(title)) return null;
  return freeSlug(ctx, next);
}
