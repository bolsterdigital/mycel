// `ctx.visits` in memory (ADR 044 rule 9), the twin of `visitConnection` in
// packages/db/src/analytics/visit-connections.ts, without its encryption.

import {
  VisitsUnavailable,
  type VisitConnection,
  type VisitCounter,
} from '../../../analytics/ports.js';
import type { TenantStore } from '../store.js';

export const memoryVisits = (
  s: TenantStore,
  counter: VisitCounter | undefined
): VisitConnection => ({
  site: async () => s.visitConnection?.site ?? null,
  async read(site, period) {
    if (!counter) throw new VisitsUnavailable('no counter is installed');
    if (s.visitConnection?.site !== site) throw new VisitsUnavailable('the connection changed');
    return counter.read({ name: site, key: s.visitConnection.key }, period);
  },
});
