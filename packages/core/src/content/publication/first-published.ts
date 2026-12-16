// The first publication of a locale as an outbox event, for whatever follows new content (a
// section's followers by mail). Ids only, never content: a subscriber reads what it needs in its
// own transaction. Rejected: an event on every publication, which every subscriber would then
// have to tell apart from a correction.

import type { TransactionContext } from '../../ports.js';
import type { ItemRecord } from '../ports.js';

/**
 * An item went live in a locale for the first time: ids, the locale and the date of its first
 * publication, which an import may set in the past. Published in the transaction of the
 * change by every route that publishes (`publishFirstPublications`). Never again for that locale:
 * a correction, or publishing after unpublishing, keeps `firstPublishedAt`.
 */
export const CONTENT_FIRST_PUBLISHED = 'content.item.first_published';
export interface ContentFirstPublishedProps {
  itemId: string;
  locale: string;
  firstPublishedAt: string;
}

/**
 * `CONTENT_FIRST_PUBLISHED` for every locale that `after` has a first publication in and
 * `before` had none. Called by each route that saves a publication: the use cases, the publish
 * job and a bulk run.
 */
export async function publishFirstPublications(
  ctx: TransactionContext,
  before: Pick<ItemRecord, 'publication'>,
  after: Pick<ItemRecord, 'id' | 'publication'>
): Promise<void> {
  for (const next of after.publication) {
    const was = before.publication.find((s) => s.locale === next.locale);
    if (was?.firstPublishedAt || !next.firstPublishedAt) continue;
    const props: ContentFirstPublishedProps = {
      itemId: after.id,
      locale: next.locale,
      firstPublishedAt: next.firstPublishedAt.toISOString(),
    };
    await ctx.events.publish({
      id: ctx.ids.next(),
      type: CONTENT_FIRST_PUBLISHED,
      tenantId: ctx.principal.tenantId,
      occurredAt: ctx.clock.now(),
      actor: ctx.principal.actor,
      props: { ...props },
    });
  }
}
