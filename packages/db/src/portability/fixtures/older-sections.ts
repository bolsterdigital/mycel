// An archive from before 0132 must import: its article names one `sectionId` and its search index
// has the column `section_id`. The revision travels as it is and the index is built again from it,
// with the section the filter of the site search asks for. It is from before 0133 too: an edition
// that left out one list names it as text, and comes in with a list of one.

import { expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sql, type Kysely } from 'kysely';
import {
  systemPrincipal,
  useCases,
  type BlobStore,
  type Invoker,
  type UnitOfWork,
} from '@mycel/core';
import { createTenant } from '../../platform.js';
import { uuidv7 } from '../../infra/ids.js';
import { enterTenant } from '../../infra/roles.js';
import type { Database } from '../../infra/schema.js';
import { exportTenant } from '../export.js';
import { importTenant, type ImportOptions } from '../import.js';

export async function checkOlderSectionsImport(options: {
  operatorDb: Kysely<Database>;
  targetDb: Kysely<Database>;
  invoker: Invoker;
  uow: UnitOfWork;
  blobs: BlobStore;
  targetBlobs: BlobStore;
  root: string;
  run: string;
  by: ImportOptions['by'];
  platform: ImportOptions['platform'];
}) {
  const { operatorDb, targetDb, invoker, blobs, targetBlobs, platform, by } = options;
  const slug = `older-${options.run}`;
  const { id } = await createTenant(
    operatorDb,
    { id: uuidv7(), slug, name: 'Older sections', locales: ['nl'] },
    platform,
    by
  );
  const admin = systemPrincipal(id, 'test');
  const section = await invoker.run(useCases.createSection, admin, {
    slug: 'stad',
    title: { nl: 'Stad' },
  });
  const { item, revision } = await invoker.run(useCases.createItem, admin, {
    slug: 'vindbaar',
    document: {
      type: 'article',
      defaultLocale: 'nl',
      locales: ['nl'],
      title: { nl: 'Vindbaar' },
      blocks: [],
      sectionIds: [section.id],
    },
  });
  await invoker.run(useCases.publishItem, admin, {
    itemId: item.id,
    revisionId: revision.id,
    locale: 'nl',
  });
  const mail = { subject: 'Stad', html: '<p>Stad</p>', text: 'Stad' };
  await options.uow.run(admin, (ctx) =>
    ctx.mailEditions.insert({
      id: uuidv7(),
      itemId: item.id,
      list: 'stad',
      recipients: 1,
      skipped: 0,
      exceptLists: ['podcast'],
      sentAt: new Date(),
      locales: [{ locale: 'nl', revisionId: revision.id, ...mail }],
    })
  );
  const dir = join(options.root, slug);
  const manifest = await exportTenant({ operatorDb, blobs, slug, out: dir, mycelVersion: 'test' });

  /** Rewrites the one line of a table, in the text form an export has, with its digest. */
  const older = async (table: string, was: string, is: string) => {
    const entry = manifest.tables[table]!;
    const path = join(dir, entry.file);
    const text = await readFile(path, 'utf8');
    expect(text.split(was)).toHaveLength(2);
    const next = text.replace(was, is);
    await writeFile(path, next);
    entry.sha256 = createHash('sha256').update(next).digest('hex');
    return entry;
  };
  await older(
    'content_revisions',
    `"sectionIds": ["${section.id}"]`,
    `"sectionId": "${section.id}"`
  );
  await older('mail_editions', `"except_list": ["podcast"]`, `"except_list": "podcast"`);
  const index = await older(
    'content_search',
    `"section_ids": ["${section.id}"]`,
    `"section_id": "${section.id}"`
  );
  index.columns = index.columns.map((c) => (c === 'section_ids' ? 'section_id' : c));
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest));

  const report = await importTenant({
    operatorDb: targetDb,
    blobs: targetBlobs,
    path: dir,
    platform,
    by,
  });
  expect(report.lines).toContain('content_search: older schema, rebuilt, 1 rows');
  // The revision is only named here if its stored text changed on the way in.
  expect(report.differences).toEqual([]);
  const { rows, editions } = await targetDb.transaction().execute(async (trx) => {
    await enterTenant(trx, id);
    return {
      rows: (
        await sql<{ item_id: string; section_ids: string[] }>`
          select item_id, section_ids from content_search`.execute(trx)
      ).rows,
      editions: (await sql`select except_list from mail_editions`.execute(trx)).rows,
    };
  });
  expect(rows).toEqual([{ item_id: item.id, section_ids: [section.id] }]);
  expect(editions).toEqual([{ except_list: ['podcast'] }]);
}
