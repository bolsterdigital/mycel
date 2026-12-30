// The podcasts of a site (0124, ADR 046) as mycel_app under RLS: the table's type and its
// repository, one row per podcast on the `updated_at` the caller read, like the sections.
//
// Rejected: a shared repository for sections and podcasts (two of its six methods would be a
// mapping per table, and only a podcast can be deleted).
import { sql, type Kysely, type Selectable } from 'kysely';
import { Podcast, type PodcastRepository } from '@mycel/core';
import type { Database, Json, Timestamp } from '../infra/schema.js';
import { toIso } from '../infra/dates.js';
import { insertedUnlessTaken, paged } from './rows.js';

export interface PodcastTable {
  id: string;
  tenant_id: string;
  slug: string;
  title: Json<Record<string, string>>;
  description: Json<Record<string, string>> | null;
  image_id: string | null;
  image_placement: Json<unknown> | null;
  maker: string | null;
  category: string | null;
  explicit: boolean;
  format: 'episodic' | 'serial';
  links: Json<unknown[]>;
  support: Json<unknown> | null;
  enabled: boolean;
  enabled_at: Timestamp | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

const toPodcast = (r: Selectable<PodcastTable>): Podcast =>
  Podcast.parse({
    id: r.id,
    slug: r.slug,
    title: r.title,
    ...(r.description ? { description: r.description } : {}),
    ...(r.image_id ? { imageId: r.image_id } : {}),
    ...(r.image_placement ? { imagePlacement: r.image_placement } : {}),
    maker: r.maker,
    category: r.category,
    explicit: r.explicit,
    format: r.format,
    links: r.links,
    support: r.support,
    enabled: r.enabled,
    enabledAt: r.enabled_at && toIso(r.enabled_at),
    createdAt: toIso(r.created_at),
    updatedAt: toIso(r.updated_at),
  });

const json = (value: unknown) => (value ? JSON.stringify(value) : null);
const fields = (p: Podcast) => ({
  slug: p.slug,
  title: JSON.stringify(p.title),
  description: json(p.description),
  image_id: p.imageId ?? null,
  image_placement: json(p.imagePlacement),
  maker: p.maker,
  category: p.category,
  explicit: p.explicit,
  format: p.format,
  links: JSON.stringify(p.links),
  support: json(p.support),
  enabled: p.enabled,
  enabled_at: p.enabledAt,
  updated_at: p.updatedAt,
});

export function podcastRepository(trx: Kysely<Database>, tenantId: string): PodcastRepository {
  const rows = () => trx.selectFrom('podcasts').selectAll();
  return {
    async get(id) {
      const r = await rows().where('id', '=', id).executeTakeFirst();
      return r ? toPodcast(r) : null;
    },
    async findBySlug(slug) {
      const r = await rows().where('slug', '=', slug).executeTakeFirst();
      return r ? toPodcast(r) : null;
    },
    async list(after, limit) {
      let q = rows();
      if (after) q = q.where('id', '<', after);
      const found = await q
        .orderBy('id', 'desc')
        .limit(limit + 1)
        .execute();
      return paged(found.map(toPodcast), limit);
    },
    insert: (p) =>
      insertedUnlessTaken('podcasts_tenant_id_slug_key', async () => {
        await trx
          .insertInto('podcasts')
          .values({ id: p.id, tenant_id: tenantId, created_at: p.createdAt, ...fields(p) })
          .execute();
      }),
    async update(p, baseUpdatedAt) {
      // A concurrent update holds the row lock; this one then re-reads the row and finds a newer
      // `updated_at`, so exactly one of them writes.
      const r = await trx
        .updateTable('podcasts')
        .set(fields(p))
        .where('id', '=', p.id)
        .where('updated_at', '=', new Date(baseUpdatedAt))
        .executeTakeFirst();
      return r.numUpdatedRows > 0n;
    },
    async named(id) {
      const { rows: found } = await sql<{ named: boolean }>`
        select exists (
          select 1 from content_block_refs f
          join content_items i on i.id = f.item_id
          where f.type = 'podcast' and f.ref_id = ${id}
            and (f.revision_id = i.latest_revision_id
                 or exists (select 1 from content_item_locales l where l.item_id = i.id
                            and f.revision_id in (l.published_revision_id, l.scheduled_revision_id)))
        ) as named`.execute(trx);
      return !!found[0]?.named;
    },
    async remove(id) {
      const r = await trx.deleteFrom('podcasts').where('id', '=', id).executeTakeFirst();
      return r.numDeletedRows > 0n;
    },
  };
}
