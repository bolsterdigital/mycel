// The host's side of the visit counter (ADR 044 rule 9): connect a site under a name, or forget it.
// A site cannot do this itself, so a test does it as the platform, like `mycel visits connect`.
import { FakeInputHasher } from '@mycel/core/testing';
import { connectVisits, disconnectVisits } from '@mycel/db';
import { asOwner } from '../invoker';

const by = () => ({
  actorId: 'e2e',
  hasher: new FakeInputHasher(process.env['AUDIT_HASH_KEY']),
});

/** `key` steers the fake counter (`packages/api/src/visits/fake.ts`). */
export const connectSite = (tenantId: string, site: string, key = 'fake-key-0123456789') =>
  asOwner((owner) =>
    connectVisits(owner, tenantId, { site, key }, process.env['CONNECTION_CREDENTIAL_KEY'], by())
  );

export const disconnectSite = (tenantId: string) =>
  asOwner((owner) => disconnectVisits(owner, tenantId, by()));
