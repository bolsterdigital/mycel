// Migrations 0094 (MY-308 PR 2) and 0132 (ADR 012 rule 1, amended 2026-12-28), replayed in that
// order: a search row gets the section and article profile of its published revision, then the
// section becomes the list `section_ids`. The migrator applied both once, on whatever rows existed
// then, so this suite publishes through the repository on two tenants, gives their revisions the
// shape they had before 0132 (one `sectionId`) and replays over rows that hold neither value. The
// outcome must be what core writes for a new row, each tenant its own.
//
// The replay works on a temporary `content_search`, which the unqualified name in both files finds
// first, in a transaction it rolls back. On the real table the `alter table` lines take an
// exclusive lock every other suite waits for, and deadlocked the parallel run; for the same reason
// 0094 runs without its own lines on `content_revisions`. The test login is a superuser
// (erasure-backups.test.ts requires it in CI), which forced RLS does not bind, so those lines are
// checked as text: forced RLS lifted before each update and restored after it.
//
// Rejected: inserting index rows by hand (tokens and access would be a second copy of what core
// derives, and the test would check the fixture, not the migration).

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Invoker, buildRegistry, systemPrincipal, useCases } from '@mycel/core';
import {
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  memoryPlatform,
  runSuffix,
} from '@mycel/core/testing';
import { createDb, createUnitOfWork, uuidv7Ids } from '../index.js';
import { migrateSchema, requireDatabase, testTenant } from '../testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

const migration = (file: string) =>
  readFile(fileURLToPath(new URL(`../../migrations/${file}`, import.meta.url)), 'utf8');

describe.skipIf(skip)('migrations 0094 and 0132', () => {
  const owner = createDb(operatorUrl);
  const app = createDb(appUrl);
  const invoker = new Invoker(
    buildRegistry(),
    createUnitOfWork(app, {
      clock: { now: () => new Date() },
      ids: uuidv7Ids,
      signer: new FakeSigner(),
      inputHasher: new FakeInputHasher(),
      dns: new FakeDns(),
      platform: memoryPlatform,
    })
  );
  let update = '';
  let sections = '';

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    sections = await migration('0132_article_sections.sql');
    expect(sections.split('\n').filter((l) => l.includes('force row level'))).toEqual([
      'alter table content_search no force row level security;',
      'alter table content_search force row level security;',
    ]);
    const text = await migration('0094_content_search_facets.sql');
    const backfill = text.slice(text.indexOf('-- backfill:begin'), text.indexOf('-- backfill:end'));
    const lines = backfill.split('\n').filter((l) => l.startsWith('alter table'));
    expect(lines).toEqual([
      'alter table content_search no force row level security;',
      'alter table content_revisions no force row level security;',
      'alter table content_search force row level security;',
      'alter table content_revisions force row level security;',
    ]);
    const from = backfill.indexOf('update content_search');
    update = backfill.slice(from, backfill.indexOf(';', from));
    expect(update).toMatch(/r\.tenant_id = s\.tenant_id/);
  });
  afterAll(async () => {
    await owner.destroy();
    await app.destroy();
  });

  async function site(name: string) {
    const { id } = await testTenant(owner, `${name}-${runSuffix()}`, { name, locales: ['nl'] });
    const admin = systemPrincipal(id, 'test');
    const section = await invoker.run(useCases.createSection, admin, {
      slug: 'verkeer',
      title: { nl: 'Verkeer' },
    });
    const publish = async (slug: string, document: Record<string, unknown>) => {
      const { item, revision } = await invoker.run(useCases.createItem, admin, {
        slug,
        document: { defaultLocale: 'nl', locales: ['nl'], blocks: [], ...document } as never,
      });
      await invoker.run(useCases.publishItem, admin, {
        itemId: item.id,
        revisionId: revision.id,
        locale: 'nl',
      });
      return item.id;
    };
    return {
      id,
      section: section.id,
      video: await publish('video', {
        type: 'article',
        title: { nl: 'Video' },
        sectionIds: [section.id],
        presentation: { profile: 'media' },
      }),
      post: await publish('post', { type: 'article', title: { nl: 'Bericht' } }),
      page: await publish('pagina', { type: 'page', title: { nl: 'Pagina' } }),
    };
  }

  it('fills sections and profile from the published revision, per tenant', async () => {
    const a = await site('facets-a');
    const b = await site('facets-b');
    const client = new pg.Client({ connectionString: operatorUrl });
    await client.connect();
    const read = async (tenant: string) =>
      (
        await client.query<{ item_id: string; section_ids: string[]; profile: string | null }>(
          `select item_id, section_ids, profile from content_search
            where tenant_id = $1 order by item_id`,
          [tenant]
        )
      ).rows;
    try {
      await client.query('begin');
      const written = { a: await read(a.id), b: await read(b.id) };
      // What the repository writes now; a new article starts as a Post.
      expect(written.a).toEqual(
        [
          { item_id: a.video, section_ids: [a.section], profile: 'media' },
          { item_id: a.post, section_ids: [], profile: 'post' },
          { item_id: a.page, section_ids: [], profile: null },
        ].sort((x, y) => (x.item_id < y.item_id ? -1 : 1))
      );
      expect(written.b.find((r) => r.item_id === b.video)?.section_ids).toEqual([b.section]);
      const both = [a.id, b.id];
      const old = await client.query(
        `update content_revisions
            set document = (document - 'sectionIds')
              || jsonb_build_object('sectionId', document->'sectionIds'->0)
          where tenant_id = any($1) and document->>'type' = 'article'`,
        [both]
      );
      expect(old.rowCount).toBe(4);
      await client.query(
        `create temporary table content_search on commit drop as
          select tenant_id, item_id, revision_id, null::uuid as section_id, null::text as profile
          from public.content_search where tenant_id = any('{${both.join()}}'::uuid[])`
      );

      await client.query(update);
      await client.query(sections);

      expect({ a: await read(a.id), b: await read(b.id) }).toEqual(written);
    } finally {
      await client.query('rollback').catch(() => undefined);
      await client.end();
    }
  });
});
