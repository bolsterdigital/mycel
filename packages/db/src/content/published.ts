// `ContentRepository.listPublished` over Postgres: one row per published locale, read
// from the publication pointer in `content_item_locales` (0011) and the revision it names, in the
// order of core's `comparePublished`. Kept out of content.ts so that file stays one adapter object.
//
// The timestamp is compared and ordered at millisecond precision, the precision of the cursor and
// of a JS Date, and the locale in the "C" collation, the code-point order of the memory adapter;
// item ids are uuids, which Postgres orders bytewise like their lowercase text. `noindex`, the
// sections and the access level are read from the published revision's document without parsing
// it: a list must not fail on one row (as `latestDocuments`), and these three are plain values.
// Rejected: a join on `latest_revision_id` (a later draft would decide) and parsing every
// document with core's schema (a whole document per row for three fields).

import { vacancyHoursBand } from '@mycel/core';
import { sql, type Kysely } from 'kysely';
import type { ContentRepository, ContentType, PublishedEntry } from '@mycel/core';
import type { Database } from '../infra/schema.js';
import { readableDocument } from './read-document.js';
import { carriesWords } from './search.js';

type Access = PublishedEntry['access'];
// Sent editions keep their list through corrections; an edition published directly for a demo
// has no send record yet and reads the list from its published revision.
const editionList = sql`coalesce((select m.list from mail_editions m where m.item_id = i.id order by m.sent_at desc, m.id limit 1), r.document#>>'{delivery,email,listId}')`;

// A revision's sections, in order, whichever shape it was saved in: the list, or the one section a
// revision from before 0132 names and keeps (core's `upgradeStoredDocument`, in SQL). A page's
// document has neither.
const SECTIONS = sql`coalesce(r.document->'sectionIds', case jsonb_typeof(r.document->'sectionId')
  when 'string' then jsonb_build_array(r.document->'sectionId') else '[]' end)`;
/** The condition that the revision stands in at least one of `ids`. */
const standsIn = (ids: readonly string[]) => sql`and ${SECTIONS} ?| ${[...ids]}::text[]`;

interface Row {
  item_id: string;
  type: ContentType;
  slug: string;
  locale: string;
  locales: string[];
  revision_id: string;
  published_at: Date | string;
  updated_at: Date | string;
  closes_on: string | null;
  noindex: boolean;
  canonical: string | null;
  section_ids: string[];
  access: Access;
  archive_slugs: Record<string, string> | null;
}

export function listPublished(trx: Kysely<Database>): ContentRepository['listPublished'] {
  return async ({ type, sectionId, closed }, after, limit) => {
    const at = sql`date_trunc('milliseconds', l.published_at)`;
    const position = after
      ? sql`and (${at} < ${after.publishedAt}
              or (${at} = ${after.publishedAt}
                  and (l.item_id > ${after.itemId}::uuid
                       or (l.item_id = ${after.itemId}::uuid
                           and l.locale collate "C" > ${after.locale}))))`
      : sql``;
    const { rows } = await sql<Row>`
      select l.item_id, i.type, i.slug, l.locale,
             array(select p.locale from content_item_locales p
                   where p.item_id = i.id and p.published_revision_id is not null
                   order by array_position(i.locales, p.locale)) as locales,
             r.id as revision_id, l.published_at, r.created_at as updated_at,
             coalesce((r.document->'seo'->>'noindex')::boolean, false) as noindex,
             r.document->'vacancy'->>'closesOn' as closes_on,
             r.document->'seo'->>'canonical' as canonical,
             ${SECTIONS} as section_ids,
             coalesce(r.document->'access'->>'level', 'public') as access,
             (select jsonb_object_agg(a.locale, a.slug) from mail_archives a
              where (i.profile = 'edition' and a.list = ${editionList})
              or (i.type = 'page' and a.page_id = i.id and exists (select 1 from mail_archives p where p.page_id = i.id and p.locale = i.default_locale and p.slug = i.slug))) as archive_slugs
      from content_item_locales l
      join content_items i on i.id = l.item_id and i.deleted_at is null
       and i.profile is distinct from 'zone'
      join content_revisions r on r.id = l.published_revision_id
      where l.published_revision_id is not null
        and (i.profile is distinct from 'edition' or coalesce((r.document#>>'{delivery,web}')::boolean, true))
        ${type ? sql`and i.type = ${type}` : sql``}
        ${sectionId ? standsIn([sectionId]) : sql``}
        ${closed ? sql`and coalesce(r.document->'access'->>'level', 'public') <> 'public'` : sql``}
        ${position}
      order by ${at} desc, l.item_id asc, l.locale collate "C" asc
      limit ${limit}
    `.execute(trx);
    return rows.map((r): PublishedEntry => ({
      itemId: r.item_id,
      type: r.type,
      slug: r.slug,
      locale: r.locale,
      locales: r.locales,
      revisionId: r.revision_id,
      publishedAt: new Date(r.published_at),
      updatedAt: new Date(r.updated_at),
      closesOn: r.closes_on ?? undefined,
      noindex: r.noindex,
      canonical: r.canonical,
      sectionIds: r.section_ids,
      access: r.access,
      ...(r.archive_slugs ? { archiveSlugs: r.archive_slugs } : {}),
    }));
  };
}

interface CardRow {
  item_id: string;
  type: ContentType;
  slug: string;
  revision_id: string;
  first_published_at: Date | string;
  document: unknown;
  total?: string | number;
  archive_slugs: Record<string, string> | null;
}

/**
 * `ContentRepository.publishedCards`: one query per overview, the published revision's
 * document included so core derives the card (`effectiveOf`) the way every other card does, after
 * projecting a restricted one (`cardDocument`). The filter is on plain values of that document
 * (access level unless `restricted` asks for every level, section, tags, dossier), as above; the
 * tag and dossier tests are jsonb containment, so every tag must be there. A document that no longer parses is left
 * out, as `latestDocuments` does, so one broken row does not empty a homepage. An agenda's test
 * and order are on the published document's event times, plain `YYYY-MM-DDTHH:mm` text, so they
 * compare as text in the byte order (`"C"`) the memory adapter's string comparison uses.
 */
export function publishedCards(trx: Kysely<Database>): ContentRepository['publishedCards'] {
  return async (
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
  ) => {
    if (ids && ids.length === 0) return [];
    const start = sql`(r.document->'event'->>'startsAt') collate "C"`;
    const end = sql`coalesce(r.document->'event'->>'endsAt', r.document->'event'->>'startsAt') collate "C"`;
    const deadline = sql`(r.document->'vacancy'->>'closesOn') collate "C"`;
    const selection = vacancies?.selection;
    const vacancy = sql`r.document->'vacancy'`;
    const minHours = sql`${vacancy}->'hours'->'min'`;
    const maxHours = sql`${vacancy}->'hours'->'max'`;
    const band = vacancyHoursBand(selection?.hours);
    const closed = vacancies?.state === 'closed';
    const at = closed
      ? deadline
      : events
        ? start
        : sql`date_trunc('milliseconds', l.first_published_at)`;
    const direction =
      closed || (events ? events.when === 'past' : order === 'newest') ? sql`desc` : sql`asc`;
    // `beside`: one side of a position in the `newest` order (first publication descending, id
    // ascending), nearest first, so `newer` is that order reversed from the position.
    const older = beside?.side === 'older';
    const position = beside && {
      at: sql`date_trunc('milliseconds', ${beside.firstPublishedAt.toISOString()}::timestamptz)`,
      id: sql`${beside.itemId}::uuid`,
    };
    const ordering = position
      ? older
        ? sql`${at} desc, l.item_id asc`
        : sql`${at} asc, l.item_id desc`
      : sql`${at} ${direction}, l.item_id asc`;
    const { rows } = await sql<CardRow>`
      select l.item_id, i.type, i.slug, r.id as revision_id, l.first_published_at, r.document,
        (select jsonb_object_agg(a.locale, a.slug) from mail_archives a
         where (i.profile = 'edition' and a.list = ${editionList})
         or (i.type = 'page' and a.page_id = i.id and exists (select 1 from mail_archives p where p.page_id = i.id and p.locale = i.default_locale and p.slug = i.slug))) as archive_slugs
        ${count ? sql`, count(*) over () as total` : sql``}
      from content_item_locales l
      join content_items i on i.id = l.item_id and i.deleted_at is null
       and i.profile is distinct from 'zone'
      join content_revisions r on r.id = l.published_revision_id
      where l.published_revision_id is not null
        and l.locale = ${locale}
        ${restricted ? sql`` : sql`and coalesce(r.document->'access'->>'level', 'public') = 'public'`}
        ${type ? sql`and i.type = ${type}` : sql``}
        ${sectionIds ? standsIn(sectionIds) : sql``}
        ${podcast ? sql`and i.type = 'article' and r.document @> ${JSON.stringify({ podcast: { podcastId: podcast.id, kind: podcast.kind } })}::jsonb` : sql``}
        ${dossierId ? sql`and r.document->'dossiers' @> ${JSON.stringify([{ itemId: dossierId }])}::jsonb` : sql``}
        ${profile ? sql`and i.profile = ${profile}` : sql``}
        ${profile === 'edition' || editions ? sql`and (i.profile is distinct from 'edition' or coalesce((r.document#>>'{delivery,web}')::boolean, true))` : sql`and i.profile is distinct from 'edition'`}
        ${words ? carriesWords(words) : sql``}
        ${listId ? sql`and ${editionList} = ${listId}` : sql``}
        ${authorId ? sql`and i.type = 'article' and r.document->'authorIds' @> ${JSON.stringify([authorId])}::jsonb` : sql``}
        ${tags?.length ? sql`and i.type = 'article' and r.document->'tags' @> ${JSON.stringify(tags)}::jsonb` : sql``}
        ${ids ? sql`and l.item_id = any(${[...ids]}::uuid[])` : sql``}
        ${exclude?.length ? sql`and l.item_id <> all(${[...exclude]}::uuid[])` : sql``}
        ${selection?.sector ? sql`and ${vacancy}->'sectors' @> ${JSON.stringify([selection.sector])}::jsonb` : sql``}
        ${selection?.region ? sql`and ${vacancy}->>'region' = ${selection.region}` : sql``}
        ${selection?.contract ? sql`and ${vacancy}->>'contract' = ${selection.contract}` : sql``}
        ${selection?.education ? sql`and ${vacancy}->>'education' = ${selection.education}` : sql``}
        ${
          band
            ? sql`and coalesce(${minHours}, ${maxHours}) <= to_jsonb(${band[1]}::int)
                      and coalesce(${maxHours}, ${minHours}) >= to_jsonb(${band[0]}::int)`
            : sql``
        }
        ${vacancies?.organisationId ? sql`and r.document->'vacancy'->>'organisationId' = ${vacancies.organisationId}` : sql``}
        ${vacancies ? (closed ? sql`and ${deadline} < ${vacancies.today}` : sql`and (${deadline} is null or ${deadline} >= ${vacancies.today})`) : sql``}
        ${
          events
            ? sql`and i.type = 'page' and i.profile = 'event' and ${start} is not null
                and ${end} ${events.when === 'upcoming' ? sql`>=` : sql`<`} ${events.now} collate "C"`
            : sql``
        }
        ${
          position
            ? older
              ? sql`and (${at} < ${position.at} or (${at} = ${position.at} and l.item_id > ${position.id}))`
              : sql`and (${at} > ${position.at} or (${at} = ${position.at} and l.item_id < ${position.id}))`
            : sql``
        }
      order by ${ordering}
      offset ${offset}
      limit ${limit}
    `.execute(trx);
    return rows.flatMap((r) => {
      const document = readableDocument(r.document);
      if (!document) return [];
      return [
        {
          itemId: r.item_id,
          type: r.type,
          slug: r.slug,
          revisionId: r.revision_id,
          firstPublishedAt: new Date(r.first_published_at),
          document,
          ...(r.archive_slugs ? { archiveSlugs: r.archive_slugs } : {}),
          ...(r.total !== undefined ? { total: Number(r.total) } : {}),
        },
      ];
    });
  };
}
