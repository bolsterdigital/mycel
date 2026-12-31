// The personal podcast feeds of supporters (0127, ADR 048) as mycel_app under RLS. A row is made and
// deleted and never changed, so renewing is a delete and an insert in the caller's transaction,
// which holds the supporter's lock.
import type { Kysely, Selectable } from 'kysely';
import type { PersonalFeed, PersonalFeedRepository } from '@mycel/core';
import type { Database, Timestamp } from '../infra/schema.js';

export interface PodcastFeedTable {
  id: string;
  tenant_id: string;
  supporter_id: string;
  podcast_id: string;
  created_at: Timestamp;
}

const toPersonalFeed = (r: Selectable<PodcastFeedTable>): PersonalFeed => ({
  id: r.id,
  supporterId: r.supporter_id,
  podcastId: r.podcast_id,
  createdAt: new Date(r.created_at),
});

export function personalFeedRepository(
  trx: Kysely<Database>,
  tenantId: string
): PersonalFeedRepository {
  async function remove(supporterId: string, podcastId: string) {
    const r = await trx
      .deleteFrom('podcast_feeds')
      .where('supporter_id', '=', supporterId)
      .where('podcast_id', '=', podcastId)
      .executeTakeFirst();
    return r.numDeletedRows > 0n;
  }
  return {
    async get(id) {
      const r = await trx
        .selectFrom('podcast_feeds')
        .selectAll()
        .where('id', '=', id)
        .executeTakeFirst();
      return r ? toPersonalFeed(r) : null;
    },
    async ofSupporter(supporterId) {
      const rows = await trx
        .selectFrom('podcast_feeds')
        .selectAll()
        .where('supporter_id', '=', supporterId)
        .orderBy('created_at')
        .orderBy('id')
        .execute();
      return rows.map(toPersonalFeed);
    },
    async replace(feed) {
      await remove(feed.supporterId, feed.podcastId);
      await trx
        .insertInto('podcast_feeds')
        .values({
          id: feed.id,
          tenant_id: tenantId,
          supporter_id: feed.supporterId,
          podcast_id: feed.podcastId,
          created_at: feed.createdAt,
        })
        .execute();
    },
    remove,
  };
}
