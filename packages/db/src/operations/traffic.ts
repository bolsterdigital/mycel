// The bytes of sound and video one tenant sent per month (0116), as mycel_app: two sums on one
// row, added to or written over in one statement, so two web processes that flush at once lose
// nothing. The Kysely type of the table stands here, beside what reads it (`infra/schema.ts` is at
// its size ceiling and names this type).

import { sql, type ColumnType, type Kysely } from 'kysely';
import type { TrafficKind, TrafficLedger } from '@mycel/core';
import type { Database, Timestamp } from '../infra/schema.js';

type Bytes = ColumnType<string, number | undefined, number>;

export interface TrafficTable {
  tenant_id: string;
  month: ColumnType<Date, string, never>;
  audio_bytes: Bytes;
  video_bytes: Bytes;
  signalled_at: Timestamp | null;
}

const COLUMN = { audio: 'audio_bytes', video: 'video_bytes' } as const satisfies Record<
  TrafficKind,
  keyof TrafficTable
>;

export function trafficLedger(db: Kysely<Database>, tenantId: string): TrafficLedger {
  const write = (month: string, kind: TrafficKind, bytes: number, adds: boolean) => {
    const column = COLUMN[kind];
    return db
      .insertInto('media_traffic')
      .values({ tenant_id: tenantId, month, [column]: bytes })
      .onConflict((oc) =>
        oc.columns(['tenant_id', 'month']).doUpdateSet({
          [column]: adds ? sql<number>`${sql.ref(`media_traffic.${column}`)} + ${bytes}` : bytes,
        })
      )
      .execute();
  };
  return {
    add: async (month, kind, bytes) => void (await write(month, kind, bytes, true)),
    set: async (month, kind, bytes) => void (await write(month, kind, bytes, false)),
    async month(month) {
      const row = await db
        .selectFrom('media_traffic')
        .select(['audio_bytes', 'video_bytes'])
        .where('tenant_id', '=', tenantId)
        .where(sql<boolean>`month = ${month}::date`)
        .executeTakeFirst();
      return { audio: Number(row?.audio_bytes ?? 0), video: Number(row?.video_bytes ?? 0) };
    },
    async claimSignal(month, threshold, at) {
      const claimed = await db
        .updateTable('media_traffic')
        .set({ signalled_at: at })
        .where('tenant_id', '=', tenantId)
        .where(sql<boolean>`month = ${month}::date`)
        .where('signalled_at', 'is', null)
        .where(sql<boolean>`audio_bytes + video_bytes >= ${threshold}`)
        .executeTakeFirst();
      return claimed.numUpdatedRows > 0n;
    },
  };
}
