// A site's visibility and its view passes in memory (ADR 047), the twin of
// packages/db/src/visibility/repository.ts.

import type { SitePassRepository, SiteVisibilityRepository } from '../../../visibility/ports.js';
import type { TenantStore } from '../store.js';

export const memorySiteVisibility = (s: TenantStore): SiteVisibilityRepository => ({
  get: async () => s.visibility,
  async set(visibility) {
    s.visibility = visibility;
  },
});

export const memorySitePasses = (s: TenantStore): SitePassRepository => ({
  async insert(pass) {
    s.sitePasses.set(pass.id, { ...pass, tokenHash: null });
  },
  async prune(operatorId, keep) {
    const newest = [...s.sitePasses.values()]
      .filter((p) => p.operatorId === operatorId)
      .sort((a, b) => +b.createdAt - +a.createdAt || b.id.localeCompare(a.id));
    for (const { id } of newest.slice(keep)) s.sitePasses.delete(id);
  },
  async redeem({ codeHash, stateHash }, { tokenHash, at, expiresAt }) {
    const row = [...s.sitePasses.values()].find(
      (p) =>
        p.tokenHash === null &&
        p.codeHash === codeHash &&
        p.stateHash === stateHash &&
        p.expiresAt > at
    );
    if (!row) return false;
    Object.assign(row, { tokenHash, expiresAt });
    return true;
  },
  stands: async (tokenHash, at) =>
    [...s.sitePasses.values()].some((p) => p.tokenHash === tokenHash && p.expiresAt > at),
});
