// Resolve the automatic overviews on the revision being sent. Each locale has its own published
// entries; keeping the ids alongside the source lets the web edition stay fixed and the next
// edition become live again (ADR 043). No copied content or counter is stored in the revision.
import { z } from 'zod';
import { defineUseCase } from '../registry.js';
import { Locale } from '../i18n/locale.js';
import { exampleId } from '../util/ids.js';
import { notFound } from '../errors.js';
import type { TransactionContext } from '../ports.js';
import type { ContentDocument, Revision } from '../content/model.js';
import type { ItemRecord } from '../content/ports.js';
import { overviewOf, type Overview } from '../content/published/overview.js';
import { storeRevision } from '../content/revisions/write.js';

export async function resolveEditionOverviews(
  ctx: TransactionContext,
  item: ItemRecord,
  revision: Revision
): Promise<{ revision: Revision; overviews: Map<string, Map<string, Overview>> }> {
  const doc = revision.document;
  const at = ctx.clock.now().toISOString();
  const overviews = new Map(doc.locales.map((locale) => [locale, new Map<string, Overview>()]));
  let changed = false;
  const blocks: ContentDocument['blocks'] = [];
  for (const block of doc.blocks) {
    if (block.type !== 'overview' || block.props.source === 'selection') {
      blocks.push(block);
      continue;
    }
    const { resolved: _resolved, ...props } = block.props;
    const items: Record<string, string[]> = {};
    for (const locale of doc.locales) {
      const overview = await overviewOf(ctx, props, locale, 1);
      overviews.get(locale)!.set(block.id, overview);
      items[locale] = overview.entries.map((entry) => entry.id);
    }
    changed = true;
    blocks.push({ ...block, props: { ...props, resolved: { at, items } } });
  }
  return {
    revision: changed ? (await storeRevision(ctx, item, { ...doc, blocks })).revision : revision,
    overviews,
  };
}

/** References in the previous sent revision, even if a referenced article has since changed. */
export const previousEditionPieces = defineUseCase({
  name: 'mailing.previous_edition.get',
  kind: 'query',
  requires: 'content:read',
  description:
    'Read the site item ids and external story URLs included in the previous sent edition of the draft’s list, in the requested locale, to recognise repeated pieces.',
  input: z.object({ itemId: z.string().guid(), locale: Locale }).strict(),
  output: z.object({ items: z.array(z.string().guid()), urls: z.array(z.string()) }),
  examples: [{ input: { itemId: exampleId(1), locale: 'nl' } }],
  async handler(ctx, { itemId, locale }) {
    const item = await ctx.content.get(itemId);
    if (!item) throw notFound('item');
    const doc = (await ctx.content.revision(itemId, item.latestRevisionId))?.document;
    const list =
      doc?.type === 'article' && doc.profile === 'edition' ? doc.delivery.email?.listId : undefined;
    const items = new Set<string>();
    const urls = new Set<string>();
    const previous = list && (await ctx.mailEditions.previous(list, locale, itemId));
    const revision = previous && (await ctx.content.revision(previous.itemId, previous.revisionId));
    if (revision)
      for (const block of revision.document.blocks) {
        if (block.type === 'overview') {
          const ids =
            block.props.resolved?.items[locale] ?? block.props.pinned.map((p) => p.itemId);
          for (const id of ids) items.add(id);
        } else if (block.type === 'stories') {
          for (const story of block.props.stories) {
            if (story.itemId) items.add(story.itemId);
            else if (story.url && story.title?.[locale]) urls.add(story.url);
          }
        }
      }
    return { items: [...items], urls: [...urls] };
  },
});
