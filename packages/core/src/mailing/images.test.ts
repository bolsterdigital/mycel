// Images drawn for a mail: one drawing per revision, locale, block and fingerprint that
// nothing replaces, and an item that takes its images along when it is thrown away or restricted.
// The memory image processor returns the drawing as JSON, so other input gives other bytes.

import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../invoke.js';
import type { ChartImage } from '../media/ports.js';
import { anonymousPrincipal, systemPrincipal } from '../principal.js';
import { MemoryUnitOfWork, TENANT, pageDocument } from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { sha256HexOfBytes } from '../util/digest.js';
import { ensureMailImage, mailImageKey } from './images.js';
import type { MailImageKey } from './ports.js';

const OTHER = '00000000-0000-4000-8000-00000000bbbb';
const admin = systemPrincipal(TENANT, 'test');
const drawn = (words: string): ChartImage => ({
  bytes: new TextEncoder().encode(words),
  width: 1200,
  height: 1200,
  alt: words,
});

describe('mail images', () => {
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  let key: MailImageKey;
  let draws: number;

  const article = (over: Record<string, unknown> = {}) => ({
    ...pageDocument({ title: { nl: 'Huren', en: 'Rents' } }),
    type: 'article' as const,
    ...over,
  });
  const make = async (over: Record<string, unknown> = {}) => {
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      document: article(over),
    });
    key = {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
      blockId: 'chart-1',
      fingerprint: 'a'.repeat(64),
    };
  };
  const ensure = (over: Partial<MailImageKey> = {}, words = 'first') =>
    uow.run(admin, (ctx) =>
      ensureMailImage(ctx, { ...key, ...over }, async () => {
        draws++;
        return drawn(words);
      })
    );
  const read = (imageId: string, tenant = TENANT) =>
    invoker.run(useCases.getMailImage, anonymousPrincipal(tenant, ['content:read']), { imageId });
  const gone = { code: 'not_found' };
  const save = async (over: Record<string, unknown>) => {
    const { item } = await invoker.run(useCases.getItem, admin, { itemId: key.itemId });
    const saved = await invoker.run(useCases.updateItem, admin, {
      itemId: key.itemId,
      baseRevisionId: item.latestRevisionId,
      document: article(over),
    });
    return saved.revision.id;
  };
  const publish = (revisionId: string, locale = 'nl') =>
    invoker.run(useCases.publishItem, admin, { itemId: key.itemId, revisionId, locale });
  const RESTRICTED = {
    access: { level: 'members', teaser: 'lead' },
    lead: { nl: 'L', en: 'L' },
  };

  beforeEach(async () => {
    uow = new MemoryUnitOfWork();
    invoker = new Invoker(buildRegistry(), uow);
    draws = 0;
    await make();
  });

  it('draws once: a retry gets the stored image, whatever it would draw now', async () => {
    const image = await ensure();
    expect(await ensure({}, 'second')).toEqual(image);
    expect(draws).toBe(1);
    const bytes = await uow.blobs.get(mailImageKey(TENANT, image.id));
    expect(new TextDecoder().decode(bytes!)).toBe('first');
    expect(await sha256HexOfBytes(bytes!)).toBe(image.checksum);
    expect(await read(image.id)).toEqual({
      id: image.id,
      checksum: image.checksum,
      width: 1200,
      height: 1200,
      alt: 'first',
    });
  });

  it('gives every locale, block, revision and drawing an image of its own', async () => {
    const image = await ensure();
    const others = [
      await ensure({ locale: 'en' }, 'en'),
      await ensure({ blockId: 'chart-2' }, 'block'),
      await ensure({ fingerprint: 'b'.repeat(64) }, 'theme'),
      await ensure({ revisionId: await save({ title: { nl: 'Nieuw', en: 'New' } }) }, 'revision'),
    ];
    expect(new Set([image, ...others].map((i) => i.id)).size).toBe(5);
    const bytes = await uow.blobs.get(mailImageKey(TENANT, image.id));
    expect(new TextDecoder().decode(bytes!)).toBe('first');
  });

  it('keeps the first image when two workers draw at the same time', async () => {
    const image = await uow.run(admin, (ctx) =>
      ensureMailImage(ctx, key, async () => {
        await ensure({}, 'winner');
        return drawn('loser');
      })
    );
    expect(image.alt).toBe('winner');
    expect(uow.store.for(TENANT).mailImages.size).toBe(1);
  });

  it('serves a draft and an edition sent only as mail, which are never published', async () => {
    expect(await read((await ensure()).id)).toMatchObject({ alt: 'first' });
    await make({
      profile: 'edition',
      delivery: { web: false, email: { listId: 'nieuws', subject: { nl: 'S', en: 'S' } } },
    });
    expect(await read((await ensure()).id)).toMatchObject({ alt: 'first' });
  });

  it('is gone while the item is in the trash and back after a restore', async () => {
    await publish(key.revisionId);
    const { id } = await ensure();
    await invoker.run(useCases.deleteItem, admin, { itemId: key.itemId });
    await expect(read(id)).rejects.toMatchObject(gone);
    await invoker.run(useCases.restoreItem, admin, { itemId: key.itemId });
    expect(await read(id)).toMatchObject({ id });
  });

  it('is gone from the moment a restricted revision is published, and stays when offline', async () => {
    await publish(key.revisionId);
    const { id } = await ensure();
    const restricted = await save(RESTRICTED);
    // Still a draft: visitors read the public revision.
    expect(await read(id)).toMatchObject({ id });
    // One locale is enough: the mail may have shown the same figures.
    await publish(restricted, 'en');
    await expect(read(id)).rejects.toMatchObject(gone);
    await publish(await save({}), 'en');
    expect(await read(id)).toMatchObject({ id });
    for (const locale of ['nl', 'en'])
      await invoker.run(useCases.unpublishItem, admin, { itemId: key.itemId, locale });
    expect(await read(id)).toMatchObject({ id });
  });

  it('follows the latest revision while nothing is published', async () => {
    const { id } = await ensure();
    await save(RESTRICTED);
    await expect(read(id)).rejects.toMatchObject(gone);
  });

  it('refuses to draw for a restricted revision', async () => {
    const revisionId = await save(RESTRICTED);
    await expect(ensure({ revisionId })).rejects.toMatchObject({
      code: 'conflict',
      issues: [{ message: 'mailing.edition.restricted' }],
    });
    expect(draws).toBe(0);
  });

  it('knows no image of another tenant', async () => {
    const { id } = await ensure();
    await expect(read(id, OTHER)).rejects.toMatchObject(gone);
  });
});
