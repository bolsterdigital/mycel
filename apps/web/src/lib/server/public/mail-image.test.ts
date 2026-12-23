// What `/_mail/<id>.png` answers, over in-memory ports: the PNG with a day of caching, and one and
// the same 404 for everything else, so the answer never says that an image exists.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ACCESS,
  Invoker,
  buildRegistry,
  ensureMailImage,
  mailImageKey,
  mailImagePath,
  systemPrincipal,
  useCases,
} from '@mycel/core';
import { MemoryUnitOfWork, pageDocument } from '@mycel/core/testing';
import { serveMailImage } from './mail-image.js';

const TENANT = '01900000-0000-7000-8000-00000000aaaa';
const OTHER = '01900000-0000-7000-8000-00000000bbbb';
const admin = systemPrincipal(TENANT, 'test');

async function setup() {
  const uow = new MemoryUnitOfWork();
  const invoker = new Invoker(buildRegistry(), uow);
  const { item, revision } = await invoker.run(useCases.createItem, admin, {
    document: { ...pageDocument({ title: { nl: 'Huren', en: 'Rents' } }), type: 'article' },
  });
  const image = await uow.run(admin, (ctx) =>
    ensureMailImage(
      ctx,
      {
        itemId: item.id,
        revisionId: revision.id,
        locale: 'nl',
        blockId: 'chart',
        fingerprint: 'a'.repeat(64),
      },
      async () => ({ bytes: new TextEncoder().encode('png'), width: 1200, height: 1200, alt: 'A' })
    )
  );
  const get = (file: string, tenant = TENANT) =>
    serveMailImage({ invoker, blobs: uow.blobs }, { id: tenant, ...DEFAULT_ACCESS }, file);
  return { uow, invoker, item, image, get, file: mailImagePath(image.id).replace('/_mail/', '') };
}

describe('mail image route', () => {
  it('serves the image for a day, never as immutable', async () => {
    const { get, file, image } = await setup();
    const res = await get(file);
    expect(res.status).toBe(200);
    expect(Object.fromEntries(res.headers)).toMatchObject({
      'content-type': 'image/png',
      'cache-control': 'public, max-age=86400',
      'x-content-type-options': 'nosniff',
      etag: `"${image.checksum}"`,
    });
    expect(await res.text()).toBe('png');
  });

  it('answers every other request with the same 404', async () => {
    const { uow, invoker, item, image, get, file } = await setup();
    const refused = async (res: Response) => {
      expect(res.status).toBe(404);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.text()).toBe('');
    };
    await refused(await get(file, OTHER));
    await refused(await get(`${OTHER}.png`));
    for (const odd of [image.id, `${image.id}.webp`, `..%2F${file}`, 'x.png', `${file}.png`])
      await refused(await get(odd));
    await invoker.run(useCases.deleteItem, admin, { itemId: item.id });
    await refused(await get(file));
    await invoker.run(useCases.restoreItem, admin, { itemId: item.id });
    expect((await get(file)).status).toBe(200);
    await uow.blobs.delete([mailImageKey(TENANT, image.id)]);
    await refused(await get(file));
  });
});
