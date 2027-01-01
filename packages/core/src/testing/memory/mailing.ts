// `mail_sends` in memory: the intent rows that make a delivery at-most-once (ADR 019 rule 6).

import type {
  MailArchivesRepository,
  MailAutomationsRepository,
  FollowTarget,
  MailFollowsRepository,
  MailDayCount,
  MailEditionsRepository,
  MailImage,
  MailImageKey,
  MailImagesRepository,
  MailSend,
  MailSendsRepository,
} from '../../mailing/ports.js';
import type {
  SendingDomainKey,
  SendingDomainRepository,
  SendingDomainRow,
} from '../../mailing/domain/ports.js';
import { dayIn } from '../../ops/model.js';
import type { MemoryStore, TenantStore } from './store.js';
import type { TenantInfo } from '../../tenants/ports.js';

export function memoryMailArchives(
  s: TenantStore,
  tenant: TenantInfo | undefined,
  lock: () => Promise<void>
): MailArchivesRepository {
  const rows = () => [...s.mailArchives.values()];
  return {
    site: async () => tenant ?? { slug: 'probe', defaultLocale: 'nl', locales: ['nl', 'en'] },
    forList: async (list) =>
      rows()
        .filter((a) => a.list === list)
        .map((a) => ({ ...a })),
    forPage: async (pageId) =>
      rows()
        .filter((a) => a.pageId === pageId)
        .map((a) => ({ ...a })),
    bySlug: async (slug) => rows().find((a) => a.slug === slug) ?? null,
    async insert(archive) {
      const key = `${archive.list}:${archive.locale}`;
      if (s.mailArchives.has(key) || rows().some((a) => a.slug === archive.slug)) return false;
      s.mailArchives.set(key, { ...archive });
      return true;
    },
    async setPage(list, pageId) {
      for (const archive of rows()) if (archive.list === list) archive.pageId = pageId;
    },
    lock,
  };
}

export function memoryMailImages(s: TenantStore): MailImagesRepository {
  const same = (a: MailImage, b: MailImageKey) =>
    a.itemId === b.itemId &&
    a.revisionId === b.revisionId &&
    a.locale === b.locale &&
    a.blockId === b.blockId &&
    a.fingerprint === b.fingerprint;
  const find = (key: MailImageKey) => [...s.mailImages.values()].find((row) => same(row, key));
  return {
    get: async (id) => structuredClone(s.mailImages.get(id) ?? null),
    find: async (key) => structuredClone(find(key) ?? null),
    async insert(image) {
      if (find(image)) return false;
      s.mailImages.set(image.id, structuredClone(image));
      return true;
    },
  };
}

/** Refused by the provider and still to be offered again. */
const isWaiting = (m: MailSend): boolean => !!m.refusedAt && !m.sentAt && !m.abandonedAt;

export function memoryMailSends(s: TenantStore): MailSendsRepository {
  return {
    get: async (key) => {
      const row = s.mailSends.get(key);
      return row ? { ...row } : null;
    },
    // The conditional upsert of the Postgres repository, one statement there and one
    // synchronous step here: nothing awaits between the check and the write.
    async claim(intent, { at, until, expected }) {
      const row = s.mailSends.get(intent.key);
      if (row) {
        const leased = row.claimedUntil !== null && row.claimedUntil > at;
        if (row.sentAt || row.abandonedAt || leased) return null;
        if ((row.attemptedAt?.getTime() ?? null) !== (expected?.getTime() ?? null)) return null;
      }
      const next: MailSend = {
        key: intent.key,
        subscriber: intent.subscriber,
        eventId: intent.eventId,
        sentAt: null,
        abandonedAt: null,
        refusedSince: null,
        providerId: null,
        lastError: null,
        outcome: null,
        ...row,
        refusedAt: null,
        correlation: intent.correlation,
        attemptedAt: new Date(at),
        claimedUntil: new Date(until),
        attempts: (row?.attempts ?? 0) + 1,
      };
      s.mailSends.set(intent.key, next);
      return { ...next };
    },
    async sent(key, at, providerId) {
      const row = s.mailSends.get(key);
      if (row) s.mailSends.set(key, { ...row, sentAt: new Date(at), providerId });
    },
    async failed(key, error, at) {
      const row = s.mailSends.get(key);
      if (row) s.mailSends.set(key, { ...row, lastError: error, claimedUntil: new Date(at) });
    },
    async refused(key, error, at) {
      const row = s.mailSends.get(key);
      if (row)
        s.mailSends.set(key, {
          ...row,
          lastError: error,
          claimedUntil: new Date(at),
          refusedAt: new Date(at),
          refusedSince: row.refusedSince ?? new Date(at),
          attempts: Math.max(0, row.attempts - 1),
        });
    },
    async reopen(limit, at) {
      const rows = [...s.mailSends.values()]
        .filter((m) => m.abandonedAt && !m.sentAt)
        .sort((a, b) => a.abandonedAt!.getTime() - b.abandonedAt!.getTime())
        .slice(0, limit)
        .map((m) => ({
          ...m,
          abandonedAt: null,
          attempts: 0,
          refusedSince: m.refusedAt && new Date(at),
        }));
      for (const row of rows) s.mailSends.set(row.key, row);
      return rows.map((row) => ({ ...row }));
    },
    async waiting() {
      const rows = [...s.mailSends.values()]
        .filter(isWaiting)
        .sort((a, b) => b.refusedAt!.getTime() - a.refusedAt!.getTime());
      const since = Math.min(...rows.map((m) => m.refusedSince!.getTime()));
      return {
        count: rows.length,
        since: rows.length ? new Date(since) : null,
        lastError: rows[0]?.lastError ?? null,
      };
    },
    async abandon(key, at, unsent = false) {
      const row = s.mailSends.get(key);
      if (row && !row.sentAt && !row.abandonedAt)
        s.mailSends.set(key, {
          ...row,
          abandonedAt: new Date(at),
          ...(unsent && {
            refusedAt: row.refusedAt ?? new Date(at),
            refusedSince: row.refusedSince ?? new Date(at),
          }),
        });
    },
    siblings: async (correlation, { since, until }) =>
      [...s.mailSends.values()]
        .filter(
          (m) =>
            m.correlation === correlation &&
            m.attemptedAt !== null &&
            m.attemptedAt >= since &&
            m.attemptedAt <= until
        )
        .map((m) => ({ ...m })),
    unresolved: async (now) =>
      [...s.mailSends.values()]
        .filter(
          (m) =>
            m.attemptedAt !== null &&
            m.sentAt === null &&
            !isWaiting(m) &&
            (m.claimedUntil === null || m.claimedUntil <= now)
        )
        .map((m) => ({ ...m })),
    daily: async (since, now, zone) => {
      const days = new Map<string, MailDayCount>();
      const add = (at: Date, field: 'sent' | 'unknown' | 'abandoned') => {
        if (at < since) return;
        const day = dayIn(at, zone);
        const row = days.get(day) ?? { day, sent: 0, unknown: 0, abandoned: 0 };
        row[field]++;
        days.set(day, row);
      };
      for (const m of s.mailSends.values()) {
        if (m.sentAt) add(m.sentAt, 'sent');
        else if (m.abandonedAt) add(m.abandonedAt, 'abandoned');
        else if (isWaiting(m)) continue;
        else if (m.attemptedAt && (m.claimedUntil === null || m.claimedUntil <= now))
          add(m.attemptedAt, 'unknown');
      }
      return [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
    },
    withoutOutcome: async (providerIds) =>
      [...s.mailSends.values()].flatMap((m) =>
        m.providerId && providerIds.includes(m.providerId) && !m.outcome ? [m.providerId] : []
      ),
    async recordOutcome(providerId, kind) {
      const row = [...s.mailSends.values()].find((m) => m.providerId === providerId);
      if (!row || row.outcome) return null;
      const next = { ...row, outcome: kind };
      s.mailSends.set(row.key, next);
      return { ...next };
    },
    attemptedSince: async (subscriber, since) =>
      [...s.mailSends.values()].filter(
        (m) => m.subscriber === subscriber && m.attemptedAt !== null && m.attemptedAt >= since
      ).length,
  };
}

/** `mail_editions` in memory: insert once, then only the two delivery fields move. */
export function memoryMailEditions(s: TenantStore): MailEditionsRepository {
  return {
    schedule: async (itemId) => structuredClone(s.editionSchedules.get(itemId) ?? null),
    async setSchedule(schedule) {
      s.editionSchedules.set(schedule.itemId, structuredClone(schedule));
    },
    async clearSchedule(itemId) {
      s.editionSchedules.delete(itemId);
    },
    async insert(edition) {
      if (s.mailEditions.has(edition.id)) throw new Error('edition exists');
      s.mailEditions.set(
        edition.id,
        structuredClone({
          ...edition,
          exceptLists: edition.exceptLists ?? [],
          deliveredThrough: null,
          completedAt: null,
        })
      );
    },
    exists: async (id) => s.mailEditions.has(id),
    get: async (id) => {
      const row = s.mailEditions.get(id);
      return row ? structuredClone(row) : null;
    },
    forItem: async (itemId) =>
      [...s.mailEditions.values()]
        .filter((e) => e.itemId === itemId)
        .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime() || (a.id < b.id ? 1 : -1))
        .map(({ deliveredThrough: _d, exceptLists: _x, locales, ...e }) =>
          structuredClone({
            ...e,
            locales: locales
              .map(({ locale, subject }) => ({ locale, subject }))
              .sort((a, b) => (a.locale < b.locale ? -1 : 1)),
          })
        ),
    async previous(list, locale, excludeItemId) {
      const edition = [...s.mailEditions.values()]
        .filter(
          (e) =>
            e.list === list &&
            e.itemId !== excludeItemId &&
            s.items.get(e.itemId)?.profile === 'edition' &&
            e.locales.some((l) => l.locale === locale)
        )
        .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime() || (a.id < b.id ? 1 : -1))[0];
      return edition
        ? {
            itemId: edition.itemId,
            revisionId: edition.locales.find((l) => l.locale === locale)!.revisionId,
          }
        : null;
    },
    async advance(id, supporterId) {
      const row = s.mailEditions.get(id);
      if (row) row.deliveredThrough = supporterId;
    },
    async complete(id, at) {
      const row = s.mailEditions.get(id);
      if (row && !row.completedAt) row.completedAt = new Date(at);
    },
  };
}

/** `mail_automations` and `mail_automation_runs` in memory (0082): one series per list. */
export function memoryMailAutomations(s: TenantStore): MailAutomationsRepository {
  const runKey = (automationId: string, supporterId: string) => `${automationId}:${supporterId}`;
  return {
    list: async () =>
      [...s.mailAutomations.values()]
        .sort((a, b) => (a.list < b.list ? -1 : 1))
        .map((a) => structuredClone(a)),
    get: async (id) => {
      const row = s.mailAutomations.get(id);
      return row ? structuredClone(row) : null;
    },
    forList: async (list) => {
      const row = [...s.mailAutomations.values()].find((a) => a.list === list);
      return row ? structuredClone(row) : null;
    },
    async save(automation) {
      const other = [...s.mailAutomations.values()].find(
        (a) => a.list === automation.list && a.id !== automation.id
      );
      if (other) throw new Error('a series for this list exists');
      s.mailAutomations.set(automation.id, structuredClone(automation));
    },
    async start(automationId, supporterId, at) {
      const key = runKey(automationId, supporterId);
      if (s.mailAutomationRuns.has(key)) return false;
      s.mailAutomationRuns.set(key, {
        automationId,
        supporterId,
        startedAt: new Date(at),
        through: -1,
      });
      return true;
    },
    run: async (automationId, supporterId) => {
      const row = s.mailAutomationRuns.get(runKey(automationId, supporterId));
      return row ? structuredClone(row) : null;
    },
    async advance(automationId, supporterId, through) {
      const row = s.mailAutomationRuns.get(runKey(automationId, supporterId));
      if (!row || row.through >= through) return false;
      row.through = through;
      return true;
    },
    reach: async (automationId) => {
      const runs = [...s.mailAutomationRuns.values()].filter(
        (r) => r.automationId === automationId
      );
      const steps = s.mailAutomations.get(automationId)?.steps.length ?? 0;
      return {
        started: runs.length,
        reached: Array.from({ length: steps }, (_, i) => runs.filter((r) => r.through >= i).length),
      };
    },
  };
}

/** Follows and announcements in memory (0097, 0126): one follow per section or podcast. */
export function memoryMailFollows(s: TenantStore): MailFollowsRepository {
  const followKey = ({ kind, id }: FollowTarget) => `${kind}:${id}`;
  // One per article and section (0133), one per article for its podcast (0126).
  const announcementKey = (itemId: string, { kind, id }: FollowTarget) =>
    kind === 'section' ? `${itemId}:${kind}:${id}` : `${itemId}:${kind}`;
  return {
    // Sections before podcasts, each by id.
    list: async () =>
      [...s.mailFollows.entries()]
        .sort(
          ([a, { target: x }], [b, { target: y }]) =>
            Number(x.kind === 'podcast') - Number(y.kind === 'podcast') || (a < b ? -1 : 1)
        )
        .map(([, f]) => structuredClone(f)),
    get: async (target) => structuredClone(s.mailFollows.get(followKey(target)) ?? null),
    async save(follow) {
      s.mailFollows.set(followKey(follow.target), structuredClone(follow));
    },
    announced: async (itemId) =>
      [...s.mailFollowAnnouncements.values()].some((a) => a.itemId === itemId),
    async announce(announcement) {
      const key = announcementKey(announcement.itemId, announcement.target);
      if (s.mailFollowAnnouncements.has(key)) return false;
      s.mailFollowAnnouncements.set(key, structuredClone(announcement));
      return true;
    },
    latest: async (target) => {
      const rows = [...s.mailFollowAnnouncements.values()]
        .filter((a) => followKey(a.target) === followKey(target))
        .sort((a, b) => b.announcedAt.getTime() - a.announcedAt.getTime());
      return structuredClone(rows[0] ?? null);
    },
  };
}

/** `ctx.sendingDomain`; an insert checks every tenant, like the unique index of `sending_domains`. */
export function memorySendingDomain(store: MemoryStore, s: TenantStore): SendingDomainRepository {
  const row = () => {
    if (!s.sendingDomain) throw new Error('this tenant has no sending domain');
    return s.sendingDomain;
  };
  /** Changes the row when it is still the registration `of`, as the keyed update in Postgres. */
  const change = (of: SendingDomainKey, values: Partial<SendingDomainRow>): boolean => {
    const r = s.sendingDomain;
    if (r?.domain !== of.domain || r.createdAt.getTime() !== of.createdAt.getTime()) return false;
    Object.assign(r, structuredClone(values));
    return true;
  };
  return {
    get: async () => structuredClone(s.sendingDomain),
    async insert({ domain, createdAt }) {
      if (s.sendingDomain || store.sendingDomainOwner(domain)) return false;
      s.sendingDomain = {
        domain,
        providerRef: null,
        records: [],
        verifiedAt: null,
        lastCheckedAt: null,
        checkFailures: 0,
        firstBulkAt: null,
        createdAt,
      };
      return true;
    },
    saveState: async (of, { providerRef, records }) => change(of, { providerRef, records }),
    setVerified: async (of, at) => change(of, { verifiedAt: at }),
    recordCheck: async (of, at, failures) =>
      change(of, { lastCheckedAt: at, checkFailures: failures }),
    async startWarmUp(at) {
      row().firstBulkAt ??= at;
    },
    async remove() {
      const had = s.sendingDomain !== null;
      s.sendingDomain = null;
      return had;
    },
  };
}
