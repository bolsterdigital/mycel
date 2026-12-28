// The audio of retained videos (0114) for one tenant, as mycel_app. Which row counts and which
// attempt wins is core's (`media/video-audio.ts`); this reads and writes the rows.
import type { Kysely, Selectable } from 'kysely';
import type { VideoAudio, VideoAudioRepository } from '@mycel/core';
import type { Database } from '../infra/schema.js';

const record = (row: Selectable<Database['managed_video_audio']>): VideoAudio => ({
  videoId: row.video_id,
  sourceVersion: row.source_version,
  profile: row.profile,
  state: row.state,
  fileId: row.file_id,
  bytes: row.bytes === null ? null : Number(row.bytes),
  sha256: row.sha256,
  durationMs: row.duration_ms,
  updatedAt: row.updated_at,
});

export function videoAudioRepository(db: Kysely<Database>, tenantId: string): VideoAudioRepository {
  const rows = () => db.selectFrom('managed_video_audio').where('tenant_id', '=', tenantId);
  return {
    async of(videoId) {
      return (await rows().selectAll().where('video_id', '=', videoId).execute()).map(record);
    },
    async save(audio) {
      const values = {
        tenant_id: tenantId,
        video_id: audio.videoId,
        source_version: audio.sourceVersion,
        profile: audio.profile,
        state: audio.state,
        file_id: audio.fileId,
        bytes: audio.bytes,
        sha256: audio.sha256,
        duration_ms: audio.durationMs,
        updated_at: audio.updatedAt,
      };
      await db
        .insertInto('managed_video_audio')
        .values(values)
        .onConflict((oc) =>
          oc.columns(['tenant_id', 'video_id', 'source_version', 'profile']).doUpdateSet(values)
        )
        .execute();
    },
    async removeOthers(videoId, keep) {
      const gone = await db
        .deleteFrom('managed_video_audio')
        .where('tenant_id', '=', tenantId)
        .where('video_id', '=', videoId)
        .where((eb) =>
          eb.or([eb('source_version', '!=', keep.sourceVersion), eb('profile', '!=', keep.profile)])
        )
        .returning('file_id')
        .execute();
      return gone.flatMap((row) => row.file_id ?? []);
    },
    async owed(profile) {
      const owed = await db
        .selectFrom('managed_videos as v')
        .innerJoin('managed_video_uploads as u', (join) =>
          join.onRef('u.tenant_id', '=', 'v.tenant_id').onRef('u.video_id', '=', 'v.id')
        )
        .leftJoin('managed_video_audio as a', (join) =>
          join
            .onRef('a.tenant_id', '=', 'v.tenant_id')
            .onRef('a.video_id', '=', 'v.id')
            .onRef('a.source_version', '=', 'v.source_version')
            .on('a.profile', '=', profile)
        )
        .select(['v.id', 'v.source_version', 'a.bytes'])
        .where('v.tenant_id', '=', tenantId)
        .where('v.has_source', '=', true)
        .where('v.trashed_at', 'is', null)
        .where('u.state', '=', 'ready')
        .where((eb) => eb.or([eb('a.state', 'is', null), eb('a.state', '=', 'over-limit')]))
        .orderBy((eb) => eb('a.state', 'is not', null))
        .orderBy('v.created_at')
        .orderBy('v.id')
        .execute();
      return owed.map((row) => ({
        videoId: row.id,
        sourceVersion: row.source_version,
        bytes: row.bytes === null ? null : Number(row.bytes),
      }));
    },
    async fileIds() {
      const named = await rows().select('file_id').where('file_id', 'is not', null).execute();
      return named.flatMap((row) => row.file_id ?? []);
    },
  };
}

/** What `usage.storageBytes` counts of it: ready audio, of videos outside the trash like media. */
export async function videoAudioBytes(db: Kysely<Database>, tenantId: string): Promise<number> {
  const row = await db
    .selectFrom('managed_video_audio as a')
    .innerJoin('managed_videos as v', (join) =>
      join.onRef('v.tenant_id', '=', 'a.tenant_id').onRef('v.id', '=', 'a.video_id')
    )
    .select(({ fn }) => fn.sum<string | null>('a.bytes').as('n'))
    .where('a.tenant_id', '=', tenantId)
    .where('a.state', '=', 'ready')
    .where('v.trashed_at', 'is', null)
    .executeTakeFirstOrThrow();
  return Number(row.n ?? 0);
}
