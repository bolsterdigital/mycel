// Announcements in memory (ADR 045), the twin of packages/db/src/announcements/repository.ts.

import { pastOwnEnd, type Announcement } from '../../../announcements/model.js';
import type { AnnouncementRepository } from '../../../announcements/ports.js';
import type { TenantStore } from '../store.js';

export function memoryAnnouncements(s: TenantStore): AnnouncementRepository {
  const rows = s.announcements;
  const put = async (bar: Announcement) => void rows.set(bar.id, structuredClone(bar));
  const read = async (id: string) => structuredClone(rows.get(id) ?? null);
  return {
    get: read,
    lock: read,
    list: async (offset, limit) =>
      structuredClone(
        [...rows.values()]
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
          .slice(offset, offset + limit)
      ),
    running: async (now) =>
      structuredClone([...rows.values()].filter((b) => b.publishedAt && !pastOwnEnd(b, now))),
    insert: put,
    update: put,
    remove: async (id) => void rows.delete(id),
  };
}
