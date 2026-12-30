// A site's starter row in memory, the twin of packages/db/src/starter/repository.ts.

import { STARTER_SENDER } from '../../../starter/model.js';
import type { StarterRepository } from '../../../starter/ports.js';
import type { TenantStore } from '../store.js';

export const memoryStarter = (s: TenantStore): StarterRepository => ({
  get: async () => structuredClone(s.starter),
  async request({ pack, locale, topic }, at) {
    if (s.starter && s.starter.state !== 'failed') return false;
    s.starter = { pack, locale, topic, state: 'queued', requestedAt: at, settledAt: null };
    return true;
  },
  async settle(state, at) {
    if (s.starter?.state !== 'queued') return false;
    s.starter = { ...s.starter, state, settledAt: at };
    return true;
  },
  async examples() {
    const { settledAt } = s.starter ?? {};
    if (!settledAt) return [];
    const others = new Set([
      ...s.trashedItems.keys(),
      ...[...s.mailArchives.values()].map((archive) => archive.pageId),
      ...[...s.revisions.values()]
        .filter(({ actor }) => actor.kind !== 'system' || actor.job !== STARTER_SENDER)
        .map((revision) => revision.itemId),
    ]);
    return [...s.items.values()]
      .filter((item) => item.createdAt <= settledAt && !others.has(item.id))
      .sort((a, b) => +a.createdAt - +b.createdAt || (a.id < b.id ? -1 : 1))
      .map(({ id, type, slug, title, defaultLocale }) =>
        structuredClone({ id, type, slug, title, defaultLocale })
      );
  },
});
