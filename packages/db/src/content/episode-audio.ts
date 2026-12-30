// The uploaded files of podcast episodes (0125) for one tenant, as mycel_app under RLS. What a part
// may be and when a file is ready is core's (`content/podcast/episode-audio.ts`); this reads and
// writes the rows.
import { sql, type Kysely, type Selectable } from 'kysely';
import type { EpisodeAudio, EpisodeAudioRepository } from '@mycel/core';
import type { Database, Json, Timestamp } from '../infra/schema.js';

export interface EpisodeAudioTable {
  tenant_id: string;
  id: string;
  filename: string;
  bytes: string | number;
  part_bytes: number;
  parts: string[];
  scan: Json<NonNullable<EpisodeAudio['scan']>> | null;
  duration_ms: number | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

const record = (row: Selectable<EpisodeAudioTable>): EpisodeAudio => ({
  id: row.id,
  filename: row.filename,
  bytes: Number(row.bytes),
  partBytes: row.part_bytes,
  parts: row.parts,
  scan: row.scan,
  durationMs: row.duration_ms,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const fields = (file: EpisodeAudio) => ({
  parts: file.parts,
  scan: file.scan && JSON.stringify(file.scan),
  duration_ms: file.durationMs,
  updated_at: file.updatedAt,
});

/** True for a row whose id a revision names, whichever revision that is. */
const NAMED = sql<boolean>`exists (
  select 1 from content_block_refs f
  where f.type = 'episode_audio' and f.ref_id = episode_audio.id)`;

export function episodeAudioRepository(
  trx: Kysely<Database>,
  tenantId: string
): EpisodeAudioRepository {
  const rows = () => trx.selectFrom('episode_audio').where('tenant_id', '=', tenantId);
  return {
    async get(id) {
      const row = await rows().selectAll().where('id', '=', id).executeTakeFirst();
      return row ? record(row) : null;
    },
    async lock(id) {
      const row = await rows().selectAll().where('id', '=', id).forUpdate().executeTakeFirst();
      return row ? record(row) : null;
    },
    async insert(file) {
      await trx
        .insertInto('episode_audio')
        .values({
          tenant_id: tenantId,
          id: file.id,
          filename: file.filename,
          bytes: file.bytes,
          part_bytes: file.partBytes,
          created_at: file.createdAt,
          ...fields(file),
        })
        .execute();
    },
    async save(file) {
      await trx
        .updateTable('episode_audio')
        .set(fields(file))
        .where('tenant_id', '=', tenantId)
        .where('id', '=', file.id)
        .execute();
    },
    async named(id) {
      const row = await rows().select(NAMED.as('named')).where('id', '=', id).executeTakeFirst();
      return !!row?.named;
    },
    async remove(id) {
      await trx
        .deleteFrom('episode_audio')
        .where('tenant_id', '=', tenantId)
        .where('id', '=', id)
        .execute();
    },
    async removeUnnamed(before) {
      await trx
        .deleteFrom('episode_audio')
        .where('tenant_id', '=', tenantId)
        .where('updated_at', '<', before)
        .where(sql<boolean>`not ${NAMED}`)
        .execute();
    },
    async ids() {
      return (await rows().select('id').execute()).map((row) => row.id);
    },
  };
}

/** What `usage.storageBytes` counts of it: every file, the size an unfinished upload will have. */
export async function episodeAudioBytes(trx: Kysely<Database>, tenantId: string): Promise<number> {
  const row = await trx
    .selectFrom('episode_audio')
    .select(({ fn }) => fn.sum<string | null>('bytes').as('n'))
    .where('tenant_id', '=', tenantId)
    .executeTakeFirstOrThrow();
  return Number(row.n ?? 0);
}
