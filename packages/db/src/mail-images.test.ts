// Images drawn for a mail against Postgres (migration 0107). The memory suite (core
// `mailing/images.test.ts`) proves who may see one; this one proves what only the database can: the
// application role cannot change or remove an image, two workers on one key keep one row, another
// tenant finds nothing, the backup's list of required files names every image, and an export without
// one is refused.
//
// Skips without DATABASE_URL and APP_DATABASE_URL; in CI that is a failure.

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  Invoker,
  buildRegistry,
  ensureMailImage,
  mailImageKey,
  useCases,
  type MailImageKey,
} from '@mycel/core';
import {
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  MemoryBlobStore,
  adminOf,
  memoryImageProcessor,
  memoryPlatform,
  pageDocument,
  runSuffix,
} from '@mycel/core/testing';
import { createDb, createUnitOfWork, exportTenant, uuidv7Ids, withTenant } from './index.js';
import { closeTenantWork, migrateSchema, requireDatabase, testTenant } from './testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

describe.skipIf(skip)('mail images over Postgres', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const blobs = new MemoryBlobStore();
  const uow = createUnitOfWork(appDb, {
    clock: { now: () => new Date() },
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
    media: { blobs, images: memoryImageProcessor },
  });
  const invoker = new Invoker(buildRegistry(), uow);
  const run = runSuffix();
  let tenantId = '';
  let otherId = '';
  let base: Omit<MailImageKey, 'blockId'>;

  const ensure = (blockId: string, words: string, drawn: () => Promise<void> = async () => {}) =>
    uow.run(adminOf(tenantId), (ctx) =>
      ensureMailImage(ctx, { ...base, blockId }, async () => {
        await drawn();
        return { bytes: new TextEncoder().encode(words), width: 1200, height: 1200, alt: words };
      })
    );
  const stored = async (id: string) =>
    new TextDecoder().decode((await blobs.get(mailImageKey(tenantId, id)))!);

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    tenantId = (await testTenant(operatorDb, `mail-images-${run}`)).id;
    otherId = (await testTenant(operatorDb, `mail-images-other-${run}`)).id;
    const { item, revision } = await invoker.run(useCases.createItem, adminOf(tenantId), {
      document: { ...pageDocument({ title: { nl: 'Huren', en: 'Rents' } }), type: 'article' },
    });
    base = {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
      fingerprint: 'a'.repeat(64),
    };
  });

  afterAll(async () => {
    await closeTenantWork(operatorDb, [tenantId, otherId]);
    await operatorDb.destroy();
    await appDb.destroy();
  });

  it('returns the stored row and lets the application role change or remove nothing', async () => {
    const image = await ensure('kept', 'first');
    expect(await ensure('kept', 'second')).toEqual(image);
    expect(await stored(image.id)).toBe('first');
    const attempt = (statement: ReturnType<typeof sql>) =>
      withTenant(appDb, adminOf(tenantId), (trx) => statement.execute(trx));
    await expect(
      attempt(sql`update mail_images set checksum = checksum where id = ${image.id}`)
    ).rejects.toThrow(/permission denied/);
    await expect(attempt(sql`delete from mail_images where id = ${image.id}`)).rejects.toThrow(
      /permission denied/
    );
  });

  it('keeps one row and one file when two workers draw the same image', async () => {
    // Both draw before either stores: the second insert waits for the first commit and is refused.
    let waiting = 0;
    let release = () => {};
    const both = new Promise<void>((resolve) => (release = resolve));
    const meet = async () => {
      if (++waiting === 2) release();
      await both;
    };
    const [a, b] = await Promise.all([ensure('raced', 'a', meet), ensure('raced', 'b', meet)]);
    expect(b).toEqual(a);
    expect(await stored(a.id)).toBe(a.alt);
    const rows = await withTenant(appDb, adminOf(tenantId), (trx) =>
      trx.selectFrom('mail_images').select('id').where('block_id', '=', 'raced').execute()
    );
    expect(rows).toEqual([{ id: a.id }]);
  });

  it('gives another tenant nothing', async () => {
    const { id } = await ensure('kept', 'first');
    expect(await uow.run(adminOf(otherId), (ctx) => ctx.mailImages.get(id))).toBeNull();
    await expect(
      invoker.run(useCases.getMailImage, adminOf(otherId), { imageId: id })
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('is on the backup list of files a snapshot must hold', async () => {
    const { id } = await ensure('kept', 'first');
    const query = await readFile(
      new URL('../../../docker/backup/media-expected.sql', import.meta.url),
      'utf8'
    );
    const { rows } = await withTenant(appDb, adminOf(tenantId), (trx) =>
      sql<{ id: string; key: string }>`${sql.raw(query)}`.execute(trx)
    );
    expect(rows).toContainEqual({ id, key: mailImageKey(tenantId, id) });
  });

  it('stops an export whose archive would miss the file', async () => {
    const { id } = await ensure('kept', 'first');
    const key = mailImageKey(tenantId, id);
    const bytes = (await blobs.get(key))!;
    const root = await mkdtemp(join(tmpdir(), 'mycel-mail-image-'));
    const write = (name: string) =>
      exportTenant({
        operatorDb,
        blobs,
        slug: `mail-images-${run}`,
        out: join(root, name),
        mycelVersion: 'test',
      });
    try {
      expect((await write('whole')).media[key]).toBeDefined();
      await blobs.delete([key]);
      await expect(write('partial')).rejects.toThrow(id);
    } finally {
      await blobs.put(key, bytes, { contentType: 'image/png' });
      await rm(root, { recursive: true });
    }
  });
});
