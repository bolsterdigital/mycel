// Announcement bars over Postgres (0113, ADR 045). Target and period are columns the database
// checks; the words are one validated jsonb value. Which bar shows is decided in core
// (`placeAnnouncements`), so `running` only leaves out what can never show again. Rejected: a
// compare-and-set on `version` in the update; the caller holds the row's lock and has compared.

import type { Kysely, Selectable } from 'kysely';
import { Announcement, type AnnouncementRepository } from '@mycel/core';
import { toIso } from '../infra/dates.js';
import type { Database } from '../infra/schema.js';
import type { AnnouncementTable } from './table.js';

type Row = Selectable<AnnouncementTable>;

const read = (row: Row): Announcement =>
  Announcement.parse({
    id: row.id,
    target: row.target_item_id
      ? { kind: 'content', itemId: row.target_item_id }
      : { kind: 'url', href: row.target_href },
    ...row.texts,
    startsAt: toIso(row.starts_at),
    end: row.ends_at ? { kind: 'at', at: toIso(row.ends_at) } : { kind: 'target' },
    publishedAt: toIso(row.published_at),
    version: row.version,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  });

/** Everything a write may change. */
const fields = ({ target, label, text, action, end, ...bar }: Announcement) => ({
  target_item_id: target.kind === 'content' ? target.itemId : null,
  target_href: target.kind === 'url' ? target.href : null,
  texts: JSON.stringify({ label, text, action }),
  starts_at: bar.startsAt,
  ends_at: end.kind === 'at' ? end.at : null,
  published_at: bar.publishedAt,
  version: bar.version,
  updated_at: bar.updatedAt,
});

export function announcementRepository(
  trx: Kysely<Database>,
  tenantId: string
): AnnouncementRepository {
  const rows = () => trx.selectFrom('site_announcements').selectAll();
  const one = async (q: ReturnType<typeof rows>) => {
    const row = await q.executeTakeFirst();
    return row ? read(row) : null;
  };
  return {
    get: (id) => one(rows().where('id', '=', id)),
    lock: (id) => one(rows().where('id', '=', id).forUpdate()),
    async list(offset, limit) {
      const found = await rows()
        .orderBy('created_at', 'desc')
        .orderBy('id', 'desc')
        .offset(offset)
        .limit(limit)
        .execute();
      return found.map(read);
    },
    async running(now) {
      const found = await rows()
        .where('published_at', 'is not', null)
        .where((eb) => eb.or([eb('ends_at', 'is', null), eb('ends_at', '>', now)]))
        .execute();
      return found.map(read);
    },
    async insert(bar) {
      await trx
        .insertInto('site_announcements')
        .values({ id: bar.id, tenant_id: tenantId, created_at: bar.createdAt, ...fields(bar) })
        .execute();
    },
    async update(bar) {
      await trx
        .updateTable('site_announcements')
        .set(fields(bar))
        .where('id', '=', bar.id)
        .execute();
    },
    async remove(id) {
      await trx.deleteFrom('site_announcements').where('id', '=', id).execute();
    },
  };
}
