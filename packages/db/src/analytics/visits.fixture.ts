// A tenant connected to the visit counter, for the suites that need a row in every tenant table.

import type { Kysely } from 'kysely';
import type { Database } from '../infra/schema.js';
import { getTenant, type PlatformActor } from '../platform.js';
import { connectVisits } from './visit-connections.js';

export async function seedVisits(
  db: Kysely<Database>,
  tenantId: string,
  encryptionKey: string,
  hasher: PlatformActor['hasher']
): Promise<void> {
  const site = (await getTenant(db, tenantId))!.primaryHostname!;
  const input = { site, key: 'a-key-of-the-fixture' };
  await connectVisits(db, tenantId, input, encryptionKey, { actorId: 'fixture', hasher });
}
