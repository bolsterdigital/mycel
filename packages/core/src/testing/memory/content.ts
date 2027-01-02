// The content ports in memory: items with their revisions and block references, and the site
// settings and brand assets that sit next to them in a tenant.

import { matchesVacancyFilters } from '../../content/vacancy/filters.js';
import { teaserBlocks } from '../../content/access/projection.js';
import { allBlocks, blockReferences } from '../../content/blocks.js';
import { documentReferences, type Revision } from '../../content/model.js';
import {
  compareItems,
  matchesItemDocument,
  matchesItemFilter,
  matchesPublishedAccess,
  type ItemFilter,
} from '../../content/listing.js';
import { comparePublished } from '../../content/published/list.js';
import {
  compareHits,
  matchesSearch,
  searchEntry,
  transcriptTokens,
} from '../../content/published/search.js';
import {
  passesSearchFilter,
  searchFacetsOf,
  searchKind,
} from '../../content/published/search-facets.js';
import type {
  PublishedCardFilter,
  PublishedCardRow,
  BulkPlanRepository,
  ContentRepository,
  ItemMatch,
  ItemRecord,
  PodcastRepository,
  PresenceRepository,
  PublishedEntry,
  PublishedHit,
  SearchQuery,
} from '../../content/ports.js';
import type { EpisodeAudioRepository } from '../../content/podcast/episode-audio.js';
import { PRESENCE_READ_LIMIT } from '../../content/presence/model.js';
import type { TransactionContext } from '../../ports.js';
import { checkSiteFontFace, type SiteFont } from '../../theme/site-fonts.js';
import { SiteRetention } from '../../ops/retention.js';
import { paged, sluggedRepository, type TenantStore } from './store.js';
import { memoryBrandProcessor } from './media.js';

/** The trash half of the content port, split off so `memoryContent` stays readable. */
function memoryTrash(
  s: TenantStore,
  kept: () => ItemRecord[]
): Pick<ContentRepository, 'lockTrashed' | 'trash' | 'restore' | 'trashed'> {
  return {
    lockTrashed: async (id) =>
      structuredClone(s.trashedItems.has(id) ? (s.items.get(id) ?? null) : null),
    async trash(itemId, at) {
      s.items.set(itemId, { ...s.items.get(itemId)!, updatedAt: at });
      s.trashedItems.set(itemId, at);
    },
    async restore(itemId, slug, at) {
      const item = s.items.get(itemId)!;
      if (kept().some((i) => i.type === item.type && i.slug === slug)) return false;
      s.items.set(itemId, { ...item, slug, updatedAt: at });
      s.trashedItems.delete(itemId);
      return true;
    },
    async trashed(offset, limit) {
      const all = [...s.trashedItems.entries()].sort(
        ([a, x], [b, y]) => y.getTime() - x.getTime() || (a < b ? 1 : -1)
      );
      return {
        rows: all.slice(offset, offset + limit).map(([id, deletedAt]) => ({
          item: structuredClone(s.items.get(id)!),
          deletedAt,
        })),
        total: all.length,
      };
    },
  };
}

/** Every hit of a question before filters and page, with its facet fields (`searchFacetsOf`). */
function memorySearchRows(s: TenantStore, kept: () => ItemRecord[]) {
  return ({ tokens, locale, reader, libraryId }: SearchQuery) =>
    kept().flatMap((item) => {
      const state = item.publication.find((p) => p.locale === locale && p.publishedRevisionId);
      if (!state) return [];
      const revision = s.revisions.get(state.publishedRevisionId!)!;
      const entry = searchEntry(revision.document, locale);
      if (entry?.access.level === 'public' && libraryId) {
        for (const block of revision.document.blocks) {
          if (block.type !== 'video') continue;
          const video = s.videos.get(block.props.videoId);
          const binding = s.videoUploads.get(block.props.videoId);
          const track = video?.publishedTracks[locale];
          if (
            track &&
            video?.hasSource &&
            !video.trashedAt &&
            binding?.libraryId === libraryId &&
            binding.state === 'ready' &&
            binding.providerId &&
            binding.mp4Height
          )
            entry.all.push(...transcriptTokens(track));
        }
      }
      const match = entry && matchesSearch(entry, tokens, reader);
      if (!match) return [];
      const hit: PublishedHit = {
        itemId: item.id,
        type: item.type,
        slug: item.slug,
        revisionId: revision.id,
        publishedAt: new Date(state.publishedAt!.getTime()),
        inTitle: match.inTitle,
      };
      return [
        {
          hit,
          kind: searchKind(item.type, entry.profile),
          sectionIds: entry.sectionIds,
          publishedAt: hit.publishedAt,
        },
      ];
    });
}

/** The public list, by core's order (`comparePublished`), over the publication pointers. */
function orderPublishedCards(
  rows: PublishedCardRow[],
  starts: ReadonlyMap<string, string>,
  {
    events,
    vacancies,
    beside,
    order,
  }: Pick<PublishedCardFilter, 'events' | 'vacancies' | 'beside' | 'order'>
): PublishedCardRow[] {
  const byId = (a: PublishedCardRow, b: PublishedCardRow) =>
    a.itemId < b.itemId ? -1 : a.itemId > b.itemId ? 1 : 0;
  if (events || vacancies?.state === 'closed') {
    const sign = events?.when === 'upcoming' ? 1 : -1;
    const start = (r: PublishedCardRow) => starts.get(r.itemId)!;
    return rows.sort((a, b) => sign * start(a).localeCompare(start(b)) || byId(a, b));
  }
  if (beside) {
    // The `newest` order's comparison; `newer` reads it in reverse from the position.
    const newest = (a: PublishedCardRow, b: PublishedCardRow) =>
      b.firstPublishedAt.getTime() - a.firstPublishedAt.getTime() || byId(a, b);
    const self = {
      itemId: beside.itemId,
      firstPublishedAt: beside.firstPublishedAt,
    } as PublishedCardRow;
    const sign = beside.side === 'older' ? 1 : -1;
    return rows.filter((r) => sign * newest(r, self) > 0).sort((a, b) => sign * newest(a, b));
  }
  const sign = order === 'newest' ? -1 : 1;
  return rows.sort(
    (a, b) => sign * (a.firstPublishedAt.getTime() - b.firstPublishedAt.getTime()) || byId(a, b)
  );
}

function memoryEditionList(s: TenantStore, item: ItemRecord, doc: PublishedCardRow['document']) {
  if (doc.type !== 'article' || doc.profile !== 'edition') return undefined;
  return (
    [...s.mailEditions.values()].find((edition) => edition.itemId === item.id)?.list ??
    doc.delivery.email?.listId
  );
}

function memoryArchiveSlugs(s: TenantStore, item: ItemRecord, doc: PublishedCardRow['document']) {
  const rows = [...s.mailArchives.values()];
  const list = memoryEditionList(s, item, doc);
  const selected = list
    ? rows.filter((row) => row.list === list)
    : rows.filter((row) => row.pageId === item.id);
  return selected.length &&
    (list || selected.some((row) => row.locale === item.defaultLocale && row.slug === item.slug))
    ? { archiveSlugs: Object.fromEntries(selected.map((row) => [row.locale, row.slug])) }
    : {};
}

function memoryPublished(
  s: TenantStore,
  kept: () => ItemRecord[]
): Pick<
  ContentRepository,
  'listPublished' | 'searchPublished' | 'searchFacets' | 'publishedCards' | 'publicFormPlacement'
> {
  const matching = memorySearchRows(s, kept);
  return {
    async publishedCards(
      {
        locale,
        type,
        sectionIds,
        podcast,
        dossierId,
        profile,
        listId,
        editions,
        words,
        authorId,
        tags,
        ids,
        exclude,
        order,
        events,
        vacancies,
        count,
        beside,
        restricted,
      },
      offset,
      limit
    ) {
      const starts = new Map<string, string>();
      const rows: PublishedCardRow[] = kept().flatMap((item) => {
        // A zone is never a card or a row of its own; an edition only where asked for (ADR 042).
        if (item.profile === 'zone' || (item.profile === 'edition' && !profile && !editions))
          return [];
        if (type && item.type !== type) return [];
        if (profile && item.profile !== profile) return [];
        if (ids && !ids.includes(item.id)) return [];
        if (exclude?.includes(item.id)) return [];
        const state = item.publication.find((p) => p.locale === locale && p.publishedRevisionId);
        if (!state) return [];
        const revision = s.revisions.get(state.publishedRevisionId!)!;
        const doc = revision.document;
        if (doc.type === 'article' && doc.profile === 'edition' && !doc.delivery.web) return [];
        if (listId && memoryEditionList(s, item, doc) !== listId) return [];
        if (doc.access.level !== 'public' && !restricted) return [];
        if (words) {
          const found = searchEntry(doc, locale);
          if (!found || !matchesSearch(found, words)) return [];
        }
        if (
          sectionIds &&
          (doc.type !== 'article' || !doc.sectionIds.some((id) => sectionIds.includes(id)))
        )
          return [];
        if (
          podcast &&
          (doc.type !== 'article' ||
            doc.podcast?.podcastId !== podcast.id ||
            doc.podcast.kind !== podcast.kind)
        )
          return [];
        if (dossierId && !doc.dossiers?.some((d) => d.itemId === dossierId)) return [];
        if (authorId && (doc.type !== 'article' || !doc.authorIds.includes(authorId))) return [];
        if (tags?.length && (doc.type !== 'article' || !tags.every((t) => doc.tags.includes(t))))
          return [];
        if (vacancies) {
          const vacancy = doc.type === 'page' ? doc.vacancy : undefined;
          if (vacancies.organisationId && vacancy?.organisationId !== vacancies.organisationId)
            return [];
          if (vacancies.selection && !matchesVacancyFilters(vacancy, vacancies.selection))
            return [];
          const deadline = vacancy?.closesOn;
          const closed = Boolean(deadline && deadline < vacancies.today);
          if (closed !== (vacancies.state === 'closed')) return [];
          if (deadline) starts.set(item.id, deadline);
        }
        if (events) {
          const at = doc.type === 'page' && doc.profile === 'event' ? doc.event : undefined;
          if (!at?.startsAt) return [];
          const upcoming = (at.endsAt ?? at.startsAt) >= events.now;
          if (upcoming !== (events.when === 'upcoming')) return [];
          starts.set(item.id, at.startsAt);
        }
        return [
          {
            itemId: item.id,
            type: item.type,
            slug: item.slug,
            revisionId: revision.id,
            firstPublishedAt: new Date(state.firstPublishedAt!.getTime()),
            document: structuredClone(doc),
            ...memoryArchiveSlugs(s, item, doc),
          },
        ];
      });
      const ordered = orderPublishedCards(rows, starts, { events, vacancies, beside, order });
      return ordered
        .slice(offset, offset + limit)
        .map((row) => (count ? { ...row, total: ordered.length } : row));
    },
    async searchPublished({ sort, ...query }, offset, limit) {
      const hits = matching(query).filter((m) => passesSearchFilter(m, query.filter ?? {}));
      return hits
        .map(({ hit }) => hit)
        .sort((a, b) => compareHits(a, b, sort))
        .slice(offset, offset + limit);
    },
    async searchFacets(query) {
      return searchFacetsOf(matching(query), query.filter ?? {});
    },
    async publicFormPlacement(formId, locale, inPrefooter, preferred) {
      const placements = kept()
        .filter((item) => {
          if (item.profile === 'zone') return false;
          const state = item.publication.find((p) => p.locale === locale);
          const revision = s.revisions.get(state?.publishedRevisionId ?? '');
          if (!revision) return false;
          const doc = revision.document;
          if (inPrefooter && doc.prefooter !== false) return true;
          if (doc.access.level !== 'public')
            return blockReferences(teaserBlocks(doc)).forms.includes(formId);
          return (s.blockRefs.get(revision.id) ?? []).some(
            (ref) => ref.type === 'form' && ref.refId === formId
          );
        })
        .sort((a, b) => a.id.localeCompare(b.id));
      const match =
        placements.find((p) => p.type === preferred?.type && p.slug === preferred.slug) ??
        placements[0];
      return match ? { type: match.type, slug: match.slug } : null;
    },
    listPublished: memoryPublishedList(s, kept),
  };
}

function memoryPublishedList(
  s: TenantStore,
  kept: () => ItemRecord[]
): ContentRepository['listPublished'] {
  return async ({ type, sectionId, closed }, after, limit) => {
    const rows: PublishedEntry[] = kept().flatMap((item) => {
      if (item.profile === 'zone') return [];
      if (type && item.type !== type) return [];
      const live = item.publication.filter((p) => p.publishedRevisionId);
      return live.flatMap((p) => {
        const revision = s.revisions.get(p.publishedRevisionId!)!;
        const doc = revision.document;
        if (doc.type === 'article' && doc.profile === 'edition' && !doc.delivery.web) return [];
        const sectionIds = doc.type === 'article' ? [...doc.sectionIds] : [];
        if (sectionId && !sectionIds.includes(sectionId)) return [];
        if (closed && doc.access.level === 'public') return [];
        return [
          {
            itemId: item.id,
            type: item.type,
            slug: item.slug,
            locale: p.locale,
            locales: live.map((l) => l.locale),
            revisionId: revision.id,
            publishedAt: new Date(p.publishedAt!.getTime()),
            updatedAt: new Date(revision.createdAt),
            closesOn: doc.type === 'page' ? doc.vacancy?.closesOn : undefined,
            noindex: doc.seo.noindex,
            canonical: doc.seo.canonical ?? null,
            sectionIds,
            access: doc.access.level,
            ...memoryArchiveSlugs(s, item, doc),
          },
        ];
      });
    });
    return rows
      .sort(comparePublished)
      .filter((r) => after === null || comparePublished(after, r) < 0)
      .slice(0, limit);
  };
}

function matchesEditionState(
  s: TenantStore,
  itemId: string,
  sent: boolean | undefined,
  scheduled: boolean | undefined
): boolean {
  return (
    (sent === undefined ||
      [...s.mailEditions.values()].some((e) => e.itemId === itemId) === sent) &&
    (scheduled === undefined || (s.editionSchedules.get(itemId)?.failure === null) === scheduled)
  );
}

/** The filters over what is published and sent, which the document alone does not answer. */
function matchesPublication(s: TenantStore, item: ItemRecord, filter: ItemFilter): boolean {
  const published = item.publication.flatMap(
    (p) => s.revisions.get(p.publishedRevisionId ?? '')?.document ?? []
  );
  return (
    matchesPublishedAccess(published, filter) &&
    matchesEditionState(s, item.id, filter.editionSent, filter.editionScheduled)
  );
}

export function memoryContent(s: TenantStore): ContentRepository {
  const insertRevision = (r: Revision) => {
    s.revisions.set(r.id, structuredClone(r));
    s.blockRefs.set(r.id, documentReferences(r.document));
  };
  // Items outside the trash, as the Postgres adapter's `items()` (ADR 030 rule 2).
  const kept = () => [...s.items.values()].filter((i) => !s.trashedItems.has(i.id));
  const liveItem = (id: string) => (s.trashedItems.has(id) ? undefined : s.items.get(id));
  return {
    // No-op, like `supporters.lock`: one process, not transactional (see memory.ts).
    lock: async (id) => structuredClone(liveItem(id) ?? null),
    get: async (id) => structuredClone(liveItem(id) ?? null),
    findBySlug: async (type, slug) =>
      structuredClone(kept().find((i) => i.type === type && i.slug === slug) ?? null),
    ...memoryTrash(s, kept),
    ...memoryPublished(s, kept),
    async list(filter, { order, after, offset, limit }) {
      const compare = compareItems(order, filter.locale);
      const matching = kept().filter((i) => {
        const latest = s.revisions.get(i.latestRevisionId);
        return (
          matchesItemFilter(i, filter) &&
          latest &&
          matchesItemDocument(latest.document, filter) &&
          matchesPublication(s, i, filter)
        );
      });
      // Found by id alone: the item a page continues after may no longer match the filter. In
      // the `created` order the id is the whole position, so it need not name an item.
      const pivot =
        after === null
          ? null
          : order.by === 'created'
            ? ({ id: after } as ItemRecord)
            : (s.items.get(after) ?? undefined);
      const rows =
        pivot === undefined
          ? []
          : matching.sort(compare).filter((r) => pivot === null || compare(r, pivot) > 0);
      const page = rows.slice(offset, offset + limit).map((r) => structuredClone(r));
      return {
        rows: page,
        next: rows.length > offset + limit ? (page.at(-1)?.id ?? null) : null,
        total: matching.length,
      };
    },
    async latestDocuments(itemIds) {
      const found = new Map();
      for (const id of itemIds) {
        const item = liveItem(id);
        const latest = item && s.revisions.get(item.latestRevisionId);
        if (latest) found.set(id, structuredClone(latest.document));
      }
      return found;
    },
    async offeredForReview(limit) {
      return kept()
        .flatMap((i) =>
          i.publication.flatMap((p) =>
            p.review
              ? [
                  {
                    itemId: i.id,
                    locale: p.locale,
                    title: i.title[p.locale] ?? i.title[i.defaultLocale] ?? null,
                    since: new Date(p.review.since),
                  },
                ]
              : []
          )
        )
        .sort((a, b) => b.since.getTime() - a.since.getTime())
        .slice(0, limit);
    },
    async insert(item, first) {
      const taken = kept().some((i) => i.type === item.type && i.slug === item.slug);
      if (taken) return false;
      s.items.set(item.id, structuredClone(item));
      insertRevision(first);
      return true;
    },
    save: async (item) => void s.items.set(item.id, structuredClone(item)),
    async setSlug(itemId, slug, at) {
      const item = s.items.get(itemId)!;
      const holder = kept().find((i) => i.type === item.type && i.slug === slug);
      if (holder && holder.id !== itemId) return false;
      s.items.set(itemId, { ...item, slug, updatedAt: at });
      return true;
    },
    redirectOf: async (type, slug) => s.redirects.get(`${type}:${slug}`)?.itemId ?? null,
    redirects: async (itemId) =>
      [...s.redirects.entries()]
        .filter(([, r]) => r.itemId === itemId)
        .map(([key, r]) => ({ slug: key.slice(key.indexOf(':') + 1), createdAt: r.createdAt }))
        .sort(
          (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.slug < b.slug ? -1 : 1)
        ),
    addRedirect: async (itemId, type, slug, at) =>
      void s.redirects.set(`${type}:${slug}`, { itemId, createdAt: at }),
    dropRedirect: async (type, slug) => s.redirects.delete(`${type}:${slug}`),
    insertRevision: async (r) => insertRevision(r),
    async find({ blockType, ref, live, type }, after, limit) {
      const matches: (ItemMatch & { id: string })[] = [];
      for (const item of kept()) {
        if (type && item.type !== type) continue;
        const revisionIds = live
          ? new Set(item.publication.flatMap((p) => p.publishedRevisionId ?? []))
          : new Set([item.latestRevisionId]);
        let found = false;
        const blockIds = new Set<string>();
        for (const id of revisionIds) {
          const typed = blockType
            ? allBlocks(s.revisions.get(id)!.document.blocks).filter((b) => b.type === blockType)
            : [];
          const refs = ref
            ? (s.blockRefs.get(id) ?? []).filter((r) => r.type === ref.type && r.refId === ref.id)
            : [];
          if ((blockType && !typed.length) || (ref && !refs.length)) continue;
          found = true;
          for (const b of typed) blockIds.add(b.id);
          for (const r of refs) if (r.blockId) blockIds.add(r.blockId);
        }
        if (found) matches.push({ id: item.id, item, blockIds: [...blockIds] });
      }
      const page = paged(matches, after, limit);
      return { ...page, rows: page.rows.map(({ item, blockIds }) => ({ item, blockIds })) };
    },
    async liveReferences(ref) {
      return [...s.items.values()].filter((item) =>
        item.publication.some((p) =>
          (s.blockRefs.get(p.publishedRevisionId ?? '') ?? []).some(
            (r) => r.type === ref.type && r.refId === ref.id
          )
        )
      ).length;
    },
    async revision(itemId, revisionId) {
      const r = s.revisions.get(revisionId);
      return r && r.itemId === itemId ? structuredClone(r) : null;
    },
    async revisions(itemId, after, limit) {
      const page = paged(
        [...s.revisions.values()].filter((r) => r.itemId === itemId),
        after,
        limit
      );
      return { ...page, rows: page.rows.map(({ document: _d, ...summary }) => summary) };
    },
  };
}

/** Theme, chrome, general settings, analytics, integrations and brand assets, each a versioned value with a compare-and-set write. */
export function memorySite(
  s: TenantStore
): Pick<
  TransactionContext,
  | 'siteSettings'
  | 'analyticsSettings'
  | 'integrationSettings'
  | 'brandAssets'
  | 'brandProcessor'
  | 'siteFonts'
> {
  return {
    analyticsSettings: {
      get: async () => structuredClone(s.analytics),
      update: async (baseVersion, value) => {
        if (s.analytics.version !== baseVersion) return null;
        s.analytics = { version: baseVersion + 1, value: structuredClone(value) };
        return s.analytics.version;
      },
    },
    integrationSettings: {
      get: async () => structuredClone(s.integrations),
      update: async (baseVersion, value) => {
        if (s.integrations.version !== baseVersion) return null;
        s.integrations = { version: baseVersion + 1, value: structuredClone(value) };
        return s.integrations.version;
      },
    },
    siteSettings: {
      theme: async () => structuredClone(s.siteTheme),
      chrome: async () => structuredClone(s.siteChrome),
      updateTheme: async (baseVersion, value) => {
        if (s.siteTheme.version !== baseVersion) return null;
        s.siteTheme = { version: baseVersion + 1, value: structuredClone(value) };
        return s.siteTheme.version;
      },
      updateChrome: async (baseVersion, value) => {
        if (s.siteChrome.version !== baseVersion) return null;
        s.siteChrome = { version: baseVersion + 1, value: structuredClone(value) };
        return s.siteChrome.version;
      },
      general: async () => structuredClone(s.siteGeneral),
      updateGeneral: async (baseVersion, value) => {
        if (s.siteGeneral.version !== baseVersion) return null;
        s.siteGeneral = { version: baseVersion + 1, value: structuredClone(value) };
        return s.siteGeneral.version;
      },
      images: async () => structuredClone(s.siteImages),
      updateImages: async (baseVersion, value) => {
        if (s.siteImages.version !== baseVersion) return null;
        s.siteImages = { version: baseVersion + 1, value: structuredClone(value) };
        return s.siteImages.version;
      },
      retention: async () => structuredClone(s.siteRetention),
      updateRetention: async (baseVersion, value) => {
        if (s.siteRetention.version !== baseVersion) return null;
        s.siteRetention = { version: baseVersion + 1, value: SiteRetention.parse(value) };
        return s.siteRetention.version;
      },
      mailSender: async () => structuredClone(s.mailSender),
      updateMailSender: async (baseVersion, value) => {
        if (s.mailSender.version !== baseVersion) return null;
        s.mailSender = { version: baseVersion + 1, value: structuredClone(value) };
        return s.mailSender.version;
      },
      paywall: async () => structuredClone(s.paywall),
      updatePaywall: async (baseVersion, value) => {
        if (s.paywall.version !== baseVersion) return null;
        s.paywall = { version: baseVersion + 1, value: structuredClone(value) };
        return s.paywall.version;
      },
    },
    brandAssets: {
      get: async (kind) => structuredClone(kind === 'logo' ? s.brandLogo : s.brandFont),
      describe: async (kind) => structuredClone(kind === 'logo' ? s.brandLogo : s.brandFont),
      replace: async (kind, baseVersion, asset) => {
        const state = kind === 'logo' ? s.brandLogo : s.brandFont;
        if (state.version !== baseVersion) return null;
        const next = { version: baseVersion + 1, asset: structuredClone(asset) };
        if (kind === 'logo') s.brandLogo = next;
        else s.brandFont = next;
        return next.version;
      },
    },
    brandProcessor: memoryBrandProcessor,
    siteFonts: {
      list: async () => structuredClone(s.siteFonts),
      face: async (role, weight, style) => {
        const font = s.siteFonts.find((f) => f.role === role);
        const face = font?.faces.find((f) => f.weight === weight && f.style === style);
        const bytes = s.siteFontBytes.get(`${role}:${weight}:${style}`);
        return face && bytes ? { bytes: bytes.slice(), sha256: face.sha256 } : null;
      },
      put: async ({ family, weight, style, bytes, sha256, replaceFamily, now }) => {
        const existing = s.siteFonts.find((f) => f.role === family.role) ?? null;
        checkSiteFontFace(existing, family, { weight, style, size: bytes.length }, replaceFamily);
        const key = (f: { weight: number; style: string }) =>
          `${family.role}:${f.weight}:${f.style}`;
        if (replaceFamily) for (const f of existing?.faces ?? []) s.siteFontBytes.delete(key(f));
        const kept = (replaceFamily ? [] : (existing?.faces ?? [])).filter(
          (f) => f.weight !== weight || f.style !== style
        );
        const font: SiteFont = {
          role: family.role,
          family: family.family,
          category: family.category,
          licence: {
            ...family.licence,
            domains: [...new Set(family.licence.domains)],
            confirmedAt: now.toISOString(),
          },
          updatedAt: now.toISOString(),
          faces: [...kept, { weight, style, sha256, bytes: bytes.length }],
        };
        s.siteFonts = [...s.siteFonts.filter((f) => f.role !== family.role), font];
        s.siteFontBytes.set(key({ weight, style }), bytes.slice());
        return structuredClone(font);
      },
      remove: async (role, face) => {
        const font = s.siteFonts.find((f) => f.role === role);
        if (!font) return false;
        const gone = font.faces.filter(
          (f) => !face || (f.weight === face.weight && f.style === face.style)
        );
        if (!gone.length) return false;
        for (const f of gone) s.siteFontBytes.delete(`${role}:${f.weight}:${f.style}`);
        font.faces = font.faces.filter((f) => !gone.includes(f));
        if (!font.faces.length) s.siteFonts = s.siteFonts.filter((f) => f !== font);
        return true;
      },
    },
  };
}

/** Immutable plans and transaction-locked receipts, separate from the composition. */
export function memoryBulkPlans(s: TenantStore, lock: () => Promise<void>): BulkPlanRepository {
  return {
    async lock(id) {
      await lock();
      return s.bulkPlans.has(id);
    },
    undoRequested: async (id) => s.bulkUndo.has(id),
    requestUndo: async (id) => {
      s.bulkUndo.add(id);
    },
    result: async (id, ordinal, phase) =>
      structuredClone(s.bulkResults.get(`${id}:${ordinal}:${phase}`) ?? null),
    record: async (id, ordinal, phase, result) => {
      s.bulkResults.set(`${id}:${ordinal}:${phase}`, structuredClone(result));
    },
    async report(id) {
      const results = [];
      for (let ordinal = 0; ordinal < (s.bulkPlans.get(id)?.items.length ?? 0); ordinal++)
        for (const phase of ['apply', 'undo'] as const) {
          const result = s.bulkResults.get(`${id}:${ordinal}:${phase}`);
          if (result) results.push({ ordinal, phase, result: structuredClone(result) });
        }
      return { undoRequested: s.bulkUndo.has(id), results };
    },
    async insert(plan) {
      if (s.bulkPlans.has(plan.id)) throw new Error('duplicate bulk plan');
      s.bulkPlans.set(plan.id, structuredClone(plan));
    },
    async get(id) {
      return structuredClone(s.bulkPlans.get(id) ?? null);
    },
  };
}

export function memoryPresence(s: TenantStore): PresenceRepository {
  return {
    async beat(entry) {
      s.presence.set(`${entry.itemId}/${JSON.stringify(entry.actor)}/${entry.sessionId}`, entry);
    },
    async active(itemId, since) {
      return [...s.presence.values()]
        .filter((e) => e.itemId === itemId && e.lastSeenAt > since)
        .sort((a, b) => b.lastSeenAt.getTime() - a.lastSeenAt.getTime())
        .slice(0, PRESENCE_READ_LIMIT);
    },
  };
}

export function memoryPodcasts(s: TenantStore): PodcastRepository {
  return {
    ...sluggedRepository(s.podcasts),
    named: async (id) =>
      [...s.items.values()].some((item) =>
        [
          item.latestRevisionId,
          ...item.publication.flatMap((p) => [p.publishedRevisionId, p.scheduledRevisionId]),
        ].some((revision) =>
          (s.blockRefs.get(revision ?? '') ?? []).some(
            (r) => r.type === 'podcast' && r.refId === id
          )
        )
      ),
    remove: async (id) => s.podcasts.delete(id),
  };
}

export function memoryEpisodeAudio(s: TenantStore): EpisodeAudioRepository {
  const files = s.episodeAudio;
  const get = async (id: string) => structuredClone(files.get(id) ?? null);
  const named = (id: string) =>
    [...s.blockRefs.values()].some((refs) =>
      refs.some((r) => r.type === 'episode_audio' && r.refId === id)
    );
  return {
    get,
    lock: get,
    insert: async (file) => void files.set(file.id, structuredClone(file)),
    save: async (file) => void files.set(file.id, structuredClone(file)),
    named: async (id) => named(id),
    remove: async (id) => void files.delete(id),
    async removeUnnamed(before) {
      for (const { id, updatedAt } of [...files.values()])
        if (updatedAt < before && !named(id)) files.delete(id);
    },
    ids: async () => [...files.keys()],
  };
}
