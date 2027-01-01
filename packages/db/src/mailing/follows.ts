// Following a section (0097) or a podcast (0126) by mail as mycel_app under RLS: one follow per
// section or podcast, and per article at most one announcement for each section (0133) and one for
// its podcast. The tables have
// one shape and differ in the column that names what is followed, so both go through one set of
// queries. Rejected: a repository per pair of tables, the same five queries twice.
import { sql, type Kysely, type Selectable } from 'kysely';
import type {
  FollowTarget,
  MailFollow,
  MailFollowAnnouncement,
  MailFollowSkip,
  MailFollowsRepository,
} from '@mycel/core';
import type { Database } from '../infra/schema.js';

const FOLLOWS = { section: 'mail_follows', podcast: 'mail_podcast_follows' } as const;
const ANNOUNCEMENTS = {
  section: 'mail_follow_announcements',
  podcast: 'mail_podcast_follow_announcements',
} as const;
const COLUMN = { section: 'section_id', podcast: 'podcast_id' } as const;
const KINDS = ['section', 'podcast'] as const;

type Kind = FollowTarget['kind'];
type FollowRow = Omit<Selectable<Database['mail_follows']>, 'section_id'> & { target: string };
type AnnouncementRow = Omit<Selectable<Database['mail_follow_announcements']>, 'section_id'> & {
  target: string;
};

const toFollow = (kind: Kind, r: FollowRow): MailFollow => ({
  target: { kind, id: r.target },
  formId: r.form_id,
  enabled: r.enabled,
  enabledSince: r.enabled_since ? new Date(r.enabled_since) : null,
  updatedAt: new Date(r.updated_at),
});

const toAnnouncement = (kind: Kind, r: AnnouncementRow): MailFollowAnnouncement => ({
  itemId: r.item_id,
  target: { kind, id: r.target },
  editionId: r.edition_id,
  skipped: r.skipped as MailFollowSkip | null,
  announcedAt: new Date(r.announced_at),
});

export function mailFollowsRepository(
  trx: Kysely<Database>,
  tenantId: string
): MailFollowsRepository {
  const follows = async (kind: Kind, id?: string) => {
    const column = sql.ref(COLUMN[kind]);
    const { rows } = await sql<FollowRow>`
      select *, ${column} as target from ${sql.table(FOLLOWS[kind])}
      ${id === undefined ? sql`` : sql`where ${column} = ${id}`} order by ${column}`.execute(trx);
    return rows.map((r) => toFollow(kind, r));
  };
  return {
    list: async () => [...(await follows('section')), ...(await follows('podcast'))],
    get: async ({ kind, id }) => (await follows(kind, id))[0] ?? null,
    async save({ target, formId, enabled, enabledSince, updatedAt }) {
      const column = sql.ref(COLUMN[target.kind]);
      await sql`
        insert into ${sql.table(FOLLOWS[target.kind])}
          (tenant_id, ${column}, form_id, enabled, enabled_since, updated_at)
        values (${tenantId}, ${target.id}, ${formId}, ${enabled}, ${enabledSince}, ${updatedAt})
        on conflict (tenant_id, ${column}) do update set
          form_id = excluded.form_id, enabled = excluded.enabled,
          enabled_since = excluded.enabled_since, updated_at = excluded.updated_at`.execute(trx);
    },
    async announced(itemId) {
      for (const kind of KINDS) {
        const { rows } = await sql`
          select 1 from ${sql.table(ANNOUNCEMENTS[kind])} where item_id = ${itemId}`.execute(trx);
        if (rows.length) return true;
      }
      return false;
    },
    async announce({ itemId, target, editionId, skipped, announcedAt }) {
      const { rows } = await sql`
        insert into ${sql.table(ANNOUNCEMENTS[target.kind])}
          (tenant_id, item_id, ${sql.ref(COLUMN[target.kind])}, edition_id, skipped, announced_at)
        values (${tenantId}, ${itemId}, ${target.id}, ${editionId}, ${skipped}, ${announcedAt})
        on conflict do nothing returning item_id`.execute(trx);
      return rows.length > 0;
    },
    async latest({ kind, id }) {
      const column = sql.ref(COLUMN[kind]);
      const { rows } = await sql<AnnouncementRow>`
        select *, ${column} as target from ${sql.table(ANNOUNCEMENTS[kind])}
        where ${column} = ${id} order by announced_at desc limit 1`.execute(trx);
      return rows[0] ? toAnnouncement(kind, rows[0]) : null;
    },
  };
}
