// A site's own font, placed by the hoster's software (ADR 013 rule 1, amendment of 2026-12-31),
// over HTTP against Postgres and the real composition root, so the file goes through the real
// WOFF2 validator. A key the hoster issued places a face with its licence, and a visitor reads the
// same bytes under the name the site serves them at. Without the licence, with another file, with
// a key the site made itself or as the site's administrator, nothing is stored.
//
// Skips without the three database URLs; in CI that is a failure.

import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  KeyCapability,
  UseCaseError,
  anonymousPrincipal,
  bytesToBase64,
  siteFontFile,
  systemPrincipal,
  useCases,
  type SiteFont,
} from '@mycel/core';
import { runSuffix } from '@mycel/core/testing';
import { createDb } from '@mycel/db';
import { closeTenantWork, migrateSchema, requireDatabase } from '@mycel/db/testing';
import { createApp } from '../app.js';
import { createRuntime, loadConfig, type Runtime } from '../runtime/compose.js';

const env = process.env;
const { skip } = requireDatabase('app', 'auth');
const TOKEN = 'hoster-font-token-0123456789abcdef';
const catalogue = (file: string) =>
  readFile(new URL(`../../../../apps/web/static/fonts/${file}`, import.meta.url));

describe.skipIf(skip)("a site's own font, placed with a key from the hoster", () => {
  const run = runSuffix();
  const operatorDb = createDb(env['DATABASE_URL']!);
  let rt: Runtime;
  let app: ReturnType<typeof createApp>;
  let woff2: Uint8Array;
  let face: Record<string, unknown>;
  const made: string[] = [];

  const send = (method: string, path: string, token: string, body?: unknown) =>
    app.request(path, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const call = (token: string, name: string, input: unknown = {}) =>
    send('POST', `/v1/${name}`, token, input);

  async function newSite(name: string): Promise<string> {
    const answer = await send('POST', '/platform/tenants', TOKEN, {
      slug: `${name}-${run}`,
      name: 'Wilgenpark',
      locales: ['nl'],
      visibility: 'closed',
    });
    const { id } = (await answer.json()) as { id: string };
    made.push(id);
    return id;
  }
  async function hosterKey(site: string): Promise<string> {
    const answer = await send('POST', `/platform/tenants/${site}/keys`, TOKEN, { name: 'Builder' });
    expect(answer.status).toBe(201);
    return ((await answer.json()) as { token: string }).token;
  }
  /** A key the site's administrator makes, with everything a key can hold. */
  const ownKey = async (site: string): Promise<string> =>
    (
      await rt.invoker.run(useCases.createKey, systemPrincipal(site, 'test'), {
        name: 'Van de site zelf',
        capabilities: [...KeyCapability.options],
      })
    ).token;
  const stored = async (site: string): Promise<SiteFont[]> =>
    (await rt.invoker.run(useCases.listSiteFonts, anonymousPrincipal(site, ['content:read']), {}))
      .fonts;

  beforeAll(async () => {
    await migrateSchema(env['DATABASE_URL']!);
    rt = createRuntime(
      loadConfig({
        ...env,
        DATABASE_URL: undefined,
        SIGNING_SECRET: env['SIGNING_SECRET'] ?? 'conformance-signing-secret',
        PUBLIC_BASE_URL: 'https://cms.example',
        SITE_URL_MODE: 'hostnames',
        PLATFORM_DOMAIN: 'sites.example',
        MAIL_FROM: env['MAIL_FROM'] ?? 'noreply@example.org',
        MAILER: 'console',
        MAIL_SPOOL_DIR: undefined,
        PLATFORM_API_TOKEN: TOKEN,
      })
    );
    app = createApp({
      invoker: rt.invoker,
      authenticate: rt.authenticateApiKey,
      platform: rt.platformApi,
    });
    woff2 = new Uint8Array(await catalogue('poppins/poppins-latin-500.woff2'));
    face = {
      role: 'heading',
      family: 'Gottak',
      category: 'sans',
      licence: {
        holder: 'Wilgenpark',
        source: 'Foundry',
        domains: ['wilgenpark.example', 'www.wilgenpark.example'],
      },
      weight: 700,
      bytes: bytesToBase64(woff2),
      selfHostingAllowed: true,
    };
  });
  afterAll(async () => {
    await closeTenantWork(operatorDb, made);
    await operatorDb.destroy();
    await rt.close();
  });

  it('places a WOFF2 with its licence, which a visitor of the site then reads', async () => {
    const site = await newSite('letter');
    const token = await hosterKey(site);
    const answer = await call(token, 'site.font.upload', face);
    expect([answer.status, await answer.json()]).toEqual([
      200,
      expect.objectContaining({
        role: 'heading',
        family: 'Gottak',
        licence: expect.objectContaining({
          holder: 'Wilgenpark',
          domains: ['wilgenpark.example', 'www.wilgenpark.example'],
          confirmedAt: expect.any(String),
        }),
        faces: [expect.objectContaining({ weight: 700, style: 'normal', bytes: woff2.length })],
      }),
    ]);

    // What the site's `/_font/<file>` route does (apps/web, `siteFontBytes`): the face by role,
    // weight and style, read as a visitor, and served only under the name its hash gives.
    const visitor = anonymousPrincipal(site, ['content:read']);
    const [font] = await stored(site);
    const read = await rt.uow.run(visitor, (ctx) => ctx.siteFonts.face('heading', 700, 'normal'));
    expect(Buffer.from(read!.bytes).equals(Buffer.from(woff2))).toBe(true);
    expect(siteFontFile('heading', font!.faces[0]!)).toBe(
      `heading-700-normal-${read!.sha256.slice(0, 16)}.woff2`
    );

    // Audited as the key's own act, like every command; the file is not in the row.
    const { rows } = await sql<Record<string, unknown>>`select * from audit_log
      where tenant_id = ${site} and operation like 'site.font.%'`.execute(operatorDb);
    expect(rows).toEqual([
      expect.objectContaining({ operation: 'site.font.upload', actor_kind: 'api-key' }),
    ]);
    expect(JSON.stringify(rows)).not.toContain(String(face['bytes']).slice(0, 64));
  });

  it('refuses a face without its licence or with another file, and stores nothing', async () => {
    const site = await newSite('weigert-letter');
    const token = await hosterKey(site);
    const { licence: _none, ...unlicensed } = face;
    const { selfHostingAllowed: _unstated, ...unconfirmed } = face;
    const png = (useCases.uploadMedia.examples[0] as { input: { bytes: string } }).input.bytes;
    for (const [why, input] of [
      ['no licence', unlicensed],
      ['no confirmation', unconfirmed],
      ['a denied confirmation', { ...face, selfHostingAllowed: false }],
      [
        'a licence without a domain',
        { ...face, licence: { holder: 'W', source: 'F', domains: [] } },
      ],
      ['a photo', { ...face, bytes: png }],
      ['half a font', { ...face, bytes: bytesToBase64(woff2.subarray(0, woff2.length / 2)) }],
      [
        'a font with something after it',
        { ...face, bytes: bytesToBase64(new Uint8Array([...woff2, 0, 0, 0, 0])) },
      ],
      ['a weight no face has', { ...face, weight: 450 }],
    ] as const)
      expect([why, (await call(token, 'site.font.upload', input)).status]).toEqual([why, 400]);
    expect(await stored(site)).toEqual([]);
  });

  it('is closed to a key the site made itself and to its administrator', async () => {
    const site = await newSite('eigen-sleutel');
    const own = await ownKey(site);
    // The key is a good one: it reads and writes the site, and still places no font.
    expect((await call(own, 'content.item.list')).status).toBe(200);
    expect((await call(own, 'site.font.upload', face)).status).toBe(403);
    await expect(
      rt.invoker.run(useCases.uploadSiteFont, systemPrincipal(site, 'test'), face as never)
    ).rejects.toMatchObject({ code: 'forbidden' } satisfies Partial<UseCaseError>);
    expect(await stored(site)).toEqual([]);

    // Nor does it take away what the hoster placed; the hoster's key does, once.
    const token = await hosterKey(site);
    expect((await call(token, 'site.font.upload', face)).status).toBe(200);
    expect((await call(own, 'site.font.delete', { role: 'heading' })).status).toBe(403);
    expect(await stored(site)).toHaveLength(1);
    const gone = await call(token, 'site.font.delete', { role: 'heading' });
    expect([gone.status, await gone.json()]).toEqual([200, { fonts: [] }]);
    expect((await call(token, 'site.font.delete', { role: 'heading' })).status).toBe(404);
  });

  it('is of one site: the key places nothing on another', async () => {
    const [mine, other] = [await newSite('eigen-letter'), await newSite('andere-letter')];
    expect((await call(await hosterKey(mine), 'site.font.upload', face)).status).toBe(200);
    expect(await stored(mine)).toHaveLength(1);
    expect(await stored(other)).toEqual([]);
  });
});
