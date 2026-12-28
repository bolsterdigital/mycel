// The delivery route's answers (TODO #10, brief decision 8) over in-memory ports: headers of a
// public variant, 304 on a matching ETag, 403 for a restricted asset without a reader's signature
// for this tenant and 200 with one, 404 for the original, an unknown file or another site's asset. Below it the admin's
// own files (TODO #10b): the original needs an operator and a signature, the thumbnail an
// operator.
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ACCESS,
  EXAMPLE_PNG,
  Invoker,
  appDelivery,
  buildRegistry,
  readerMediaScope,
  bytesToBase64,
  systemPrincipal,
  useCases,
  type Principal,
} from '@mycel/core';
import { FakeClock, FakeSigner, MemoryUnitOfWork, principal } from '@mycel/core/testing';
import { ORIGINAL_TTL_MS, serveAdminMedia, serveMedia, signedOriginalPath } from './media.js';

const TENANT = '01900000-0000-7000-8000-00000000aaaa';
const OTHER = '01900000-0000-7000-8000-00000000bbbb';
const site = (id: string) => ({ id, ...DEFAULT_ACCESS });

async function setup() {
  const clock = new FakeClock();
  const signer = new FakeSigner();
  const uow = new MemoryUnitOfWork({ clock, signer });
  const invoker = new Invoker(buildRegistry(), uow);
  const upload = (input: Record<string, unknown> = {}) =>
    invoker.run(useCases.uploadMedia, systemPrincipal(TENANT, 'test'), {
      filename: 'pixel.png',
      contentType: 'image/png',
      bytes: EXAMPLE_PNG,
      ...input,
    });
  const deps = { uow, blobs: uow.blobs, signer, clock };
  const get = (id: string, file: string, query = '', tenant = TENANT, etag: string | null = null) =>
    serveMedia(
      deps,
      site(tenant),
      id,
      file,
      new URL(`https://probe.example/media/${id}/${file}${query}`),
      etag
    );
  const remove = (id: string) =>
    invoker.run(useCases.deleteMedia, systemPrincipal(TENANT, 'test'), { id });
  const admin = (
    principal: Principal | null,
    id: string,
    /** `original` or a variant's file name. */
    which: string,
    query = ''
  ) =>
    serveAdminMedia(
      deps,
      principal,
      id,
      which,
      new URL(`https://mycel.example/admin/probe/media/${id}/${which}${query}`)
    );
  return { upload, get, remove, admin, signer, clock, deps };
}

describe('media delivery route', () => {
  it('serves a public variant with immutable caching and its ETag', async () => {
    const { upload, get } = await setup();
    const m = await upload();
    const res = await get(m.id, 'w1.webp');
    expect(res.status).toBe(200);
    expect(Object.fromEntries(res.headers)).toMatchObject({
      'content-type': 'image/webp',
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
      etag: `"${m.checksum}:w1.webp"`,
      'content-length': String((await res.clone().arrayBuffer()).byteLength),
    });
    expect(bytesToBase64(new Uint8Array(await res.arrayBuffer()))).toBe(EXAMPLE_PNG);
    expect((await get(m.id, 'w1.webp', '', TENANT, `"${m.checksum}:w1.webp"`)).status).toBe(304);
  });

  it('never serves the original, an unknown file or another site’s asset', async () => {
    const { upload, get, signer, clock } = await setup();
    const m = await upload();
    expect((await get(m.id, 'original.png')).status).toBe(404);
    const signed = await appDelivery.signedVariantPath(
      signer,
      m.id,
      'original.png',
      new Date(+clock.now() + 60_000)
    );
    expect((await get(m.id, 'original.png', signed.slice(signed.indexOf('?')))).status).toBe(404);
    expect((await get(m.id, 'w9999.avif')).status).toBe(404);
    expect((await get(m.id, '..%2Foriginal.png')).status).toBe(404);
    expect((await get('not-a-uuid', 'w1.webp')).status).toBe(404);
    expect((await get(m.id, 'w1.webp', '', OTHER)).status).toBe(404);
  });

  it('opens a restricted asset only with a reader’s valid, unexpired signature, never to a shared cache', async () => {
    const { upload, get, signer, clock } = await setup();
    const m = await upload({ access: 'restricted' });
    const denied = await get(m.id, 'w1.avif');
    expect(denied.status).toBe(403);
    expect(denied.headers.get('cache-control')).toBe('private, no-store');

    const item = '01900000-0000-7000-8000-0000000000c1';
    const sign = (file: string, scope?: string) =>
      appDelivery
        .signedVariantPath(signer, m.id, file, new Date(+clock.now() + 600_000), scope)
        .then((path) => path.slice(path.indexOf('?')));
    const query = await sign('w1.avif', readerMediaScope(TENANT, item, 'nl'));
    const ok = await get(m.id, 'w1.avif', query);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('private, no-store');
    expect(ok.headers.get('etag')).not.toBeNull();
    // The signature is for one file, one scope and one tenant, and it expires.
    expect((await get(m.id, 'w1.webp', query)).status).toBe(403);
    const forged = query.replace(`for=${encodeURIComponent(`${TENANT}/${item}/nl`)}`, (f) =>
      f.replace('%2Fnl', '%2Fen')
    );
    expect(forged).not.toBe(query);
    expect((await get(m.id, 'w1.avif', forged)).status).toBe(403);
    expect((await get(m.id, 'w1.avif', query.replace(/sig=[^&]+/, 'sig=x'))).status).toBe(403);
    // An unscoped path (the admin's kind) and one for another tenant open nothing on the site.
    expect((await get(m.id, 'w1.avif', await sign('w1.avif'))).status).toBe(403);
    const other = await sign('w1.avif', readerMediaScope(OTHER, item, 'nl'));
    expect((await get(m.id, 'w1.avif', other)).status).toBe(403);
    clock.advance(600_001);
    expect((await get(m.id, 'w1.avif', query)).status).toBe(403);
  });

  it('serves a PDF inline under its own name', async () => {
    const { upload, get } = await setup();
    const m = await upload({
      filename: 'jaarverslag 2026 – définitief.pdf',
      contentType: 'application/pdf',
      bytes: btoa('%PDF-1.7\n%%EOF'),
    });
    const res = await get(m.id, 'file.pdf');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toBe(
      `inline; filename="jaarverslag 2026 _ d_finitief.pdf"; filename*=UTF-8''${encodeURIComponent('jaarverslag 2026 – définitief.pdf')}`
    );
  });

  describe('a sound file answers a player', () => {
    const FRAME = [0xff, 0xfb, 0x90, 0x64, 1, 2, 3, 4, 5, 6];
    const sound = async () => {
      const { upload, deps } = await setup();
      const m = await upload({
        filename: 'raad-opname-def.mp3',
        contentType: 'audio/mpeg',
        bytes: btoa(String.fromCharCode(...FRAME)),
      });
      const asked = (range: string | null, ifRange: string | null = null, query = '') =>
        serveMedia(
          deps,
          site(TENANT),
          m.id,
          'file.mp3',
          new URL(`https://probe.example/media/${m.id}/file.mp3${query}`),
          null,
          { method: 'GET', range, ifRange }
        );
      return { m, asked };
    };
    const body = async (res: Response) => [...new Uint8Array(await res.arrayBuffer())];

    it('whole, saying it takes ranges and without its stored name', async () => {
      const { asked } = await sound();
      const res = await asked(null);
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('audio/mpeg');
      expect(res.headers.get('accept-ranges')).toBe('bytes');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      expect(res.headers.get('content-disposition')).toBeNull();
      expect(await body(res)).toEqual(FRAME);
    });

    it.each([
      ['bytes=2-4', 2, 4],
      ['bytes=8-', 8, 9],
      ['bytes=-3', 7, 9],
      ['bytes=8-99', 8, 9],
      ['bytes=-99', 0, 9],
      ['bytes=0-0', 0, 0],
    ])('%s is that part of it', async (range, start, end) => {
      const { asked } = await sound();
      const res = await asked(range);
      expect(res.status).toBe(206);
      expect(res.headers.get('content-range')).toBe(`bytes ${start}-${end}/10`);
      expect(res.headers.get('content-length')).toBe(String(end - start + 1));
      expect(await body(res)).toEqual(FRAME.slice(start, end + 1));
    });

    it.each(['bytes=10-', 'bytes=-0'])('%s is outside it: 416 with the size', async (range) => {
      const { asked } = await sound();
      const res = await asked(range);
      expect(res.status).toBe(416);
      expect(res.headers.get('content-range')).toBe('bytes */10');
    });

    it.each(['bytes=0-1,3-4', 'bytes=4-2', 'bytes=-', 'seconds=1-2', 'bytes=a-b'])(
      '%s is ignored: the whole file',
      async (range) => {
        const { asked } = await sound();
        const res = await asked(range);
        expect(res.status).toBe(200);
        expect(await body(res)).toEqual(FRAME);
      }
    );

    it('If-Range with another version gets the whole file, with this one the part', async () => {
      const { asked } = await sound();
      const etag = (await asked(null)).headers.get('etag');
      expect((await asked('bytes=2-4', '"other"')).status).toBe(200);
      expect((await asked('bytes=2-4', etag)).status).toBe(206);
    });

    it('a range opens nothing: a restricted file still wants its signature', async () => {
      const { upload, deps } = await setup();
      const m = await upload({
        filename: 'a.mp3',
        contentType: 'audio/mpeg',
        bytes: btoa(String.fromCharCode(...FRAME)),
        access: 'restricted',
      });
      const res = await serveMedia(
        deps,
        site(TENANT),
        m.id,
        'file.mp3',
        new URL(`https://probe.example/media/${m.id}/file.mp3`),
        null,
        { method: 'GET', range: 'bytes=0-3', ifRange: null }
      );
      expect(res.status).toBe(403);
      expect(res.headers.get('content-range')).toBeNull();
      expect(await res.arrayBuffer()).toHaveProperty('byteLength', 0);
    });

    it('a range on another kind of file changes nothing', async () => {
      const { upload, deps } = await setup();
      const m = await upload({
        filename: 'a.pdf',
        contentType: 'application/pdf',
        bytes: btoa('%PDF-1.7\n%%EOF'),
      });
      const res = await serveMedia(
        deps,
        site(TENANT),
        m.id,
        'file.pdf',
        new URL(`https://probe.example/media/${m.id}/file.pdf`),
        null,
        { method: 'GET', range: 'bytes=0-3', ifRange: null }
      );
      expect(res.status).toBe(200);
      expect(res.headers.get('accept-ranges')).toBeNull();
    });
  });

  it('answers 404 once the asset is deleted, before the purge has run', async () => {
    const { upload, get, remove } = await setup();
    const m = await upload();
    expect((await get(m.id, 'thumb.webp')).status).toBe(200);
    await remove(m.id);
    expect((await get(m.id, 'thumb.webp')).status).toBe(404);
  });
});

describe('admin media files', () => {
  const operator = (tenantId = TENANT): Principal =>
    principal({
      tenantId,
      actor: { kind: 'operator', operatorId: 'op-1' },
      capabilities: ['media:read', 'media:write'],
    });
  const signed = async (
    signer: FakeSigner,
    clock: FakeClock,
    m: Awaited<ReturnType<Awaited<ReturnType<typeof setup>>['upload']>>
  ) => {
    const path = await signedOriginalPath(
      signer,
      'probe',
      m,
      new Date(+clock.now() + ORIGINAL_TTL_MS)
    );
    expect(path.startsWith(`/admin/probe/media/${m.id}/original?exp=`)).toBe(true);
    return path.slice(path.indexOf('?'));
  };

  it('refuses the original without a session, and with a session but no valid signature', async () => {
    const { upload, admin, signer, clock } = await setup();
    const m = await upload();
    const query = await signed(signer, clock, m);
    const anonymous = await admin(null, m.id, 'original', query);
    expect(anonymous.status).toBe(403);
    expect(anonymous.headers.get('cache-control')).toBe('private, no-store');
    expect((await admin(operator(), m.id, 'original')).status).toBe(403);
    expect((await admin(operator(), m.id, 'original', '?exp=99999999999&sig=forged')).status).toBe(
      403
    );
    // A member without media:read has no business with the library.
    expect((await admin({ ...operator(), capabilities: [] }, m.id, 'original', query)).status).toBe(
      403
    );
    // The link expires after ten minutes.
    clock.advance(ORIGINAL_TTL_MS + 1);
    expect((await admin(operator(), m.id, 'original', query)).status).toBe(403);
  });

  it('serves the original with a session and a signature, as a private attachment', async () => {
    const { upload, admin, signer, clock } = await setup();
    const m = await upload({ filename: 'demo op het plein.png' });
    const res = await admin(operator(), m.id, 'original', await signed(signer, clock, m));
    expect(res.status).toBe(200);
    expect(Object.fromEntries(res.headers)).toMatchObject({
      'content-type': 'image/png',
      'cache-control': 'private, no-store',
      'content-disposition': 'attachment; filename="demo op het plein.png"',
      'x-content-type-options': 'nosniff',
    });
    expect(bytesToBase64(new Uint8Array(await res.arrayBuffer()))).toBe(EXAMPLE_PNG);
  });

  it('hands out the stored file of a PDF, which has no separate original', async () => {
    const { upload, admin, signer, clock } = await setup();
    const m = await upload({
      filename: 'verslag.pdf',
      contentType: 'application/pdf',
      bytes: btoa('%PDF-1.7\n%%EOF'),
    });
    const query = await signed(signer, clock, m);
    expect(query).toBeTruthy();
    const res = await admin(operator(), m.id, 'original', query);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('application/pdf');
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="verslag.pdf"');
    // A PDF has no thumbnail, and its file is the download: never without a signature.
    expect((await admin(operator(), m.id, 'thumb.webp')).status).toBe(404);
    expect((await admin(operator(), m.id, 'file.pdf')).status).toBe(404);
  });

  it('answers 404 for another site’s asset, even with a valid signature', async () => {
    const { upload, admin, signer, clock } = await setup();
    const m = await upload();
    const query = await signed(signer, clock, m);
    expect((await admin(operator(OTHER), m.id, 'original', query)).status).toBe(404);
    expect((await admin(operator(OTHER), m.id, 'thumb.webp')).status).toBe(404);
    expect((await admin(operator(), 'not-a-uuid', 'original', query)).status).toBe(404);
  });

  it('serves the thumbnail to an operator, privately, and nothing once deleted', async () => {
    const { upload, admin, remove } = await setup();
    const m = await upload({ access: 'restricted' });
    expect((await admin(null, m.id, 'thumb.webp')).status).toBe(403);
    const res = await admin(operator(), m.id, 'thumb.webp');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(res.headers.get('cache-control')).toBe('private, max-age=300');
    await remove(m.id);
    expect((await admin(operator(), m.id, 'thumb.webp')).status).toBe(404);
  });

  it('serves another variant for the preview, never the original under a variant name', async () => {
    const { upload, admin } = await setup();
    const m = await upload({ access: 'restricted' });
    const variant = m.variants.find((v) => v.name.startsWith('w') && v.format === 'webp');
    expect(variant).toBeTruthy();
    const file = `${variant!.name}.webp`;
    expect((await admin(null, m.id, file)).status).toBe(403);
    const res = await admin(operator(), m.id, file);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(res.headers.get('cache-control')).toBe('private, max-age=300');
    for (const other of ['original.png', 'w99999.webp', '..%2Fthumb.webp', 'thumb.png'])
      expect((await admin(operator(), m.id, other)).status, other).toBe(404);
  });
});
