// `/platform/tenants/:id/visits` over HTTP (ADR 044 rule 9), without a database: who may ask, what
// is refused before the store is reached, and that the key is in no answer and no log line.

import { describe, expect, it } from 'vitest';
import { createPlatformApp, type PlatformStore } from '../platform.js';

const TOKEN = 'platform-visits-token-0123456789abcdef';
const ID = '01900000-0000-7000-8000-0000000000a1';
const KEY = 'a-read-only-key-of-one-site';

function setup() {
  const calls: unknown[] = [];
  const lines: string[] = [];
  const write = (message: string, fields?: unknown) =>
    void lines.push(message + JSON.stringify(fields));
  const log = { debug: write, info: write, warn: write, error: write, child: () => log };
  const known = (id: string) => id === ID;
  const store = {
    async connectVisits(id: string, input: { site: string }) {
      calls.push(input);
      return known(id) ? { site: input.site, connectedAt: '2026-12-29T12:00:00.000Z' } : null;
    },
    visitConnection: async (id: string) => (known(id) ? { connection: null } : null),
    disconnectVisits: async (id: string) => (known(id) ? { connection: null } : null),
  } as unknown as PlatformStore;
  const app = createPlatformApp({ token: TOKEN, store, log });
  const call = (method: string, body?: unknown, id = ID, token = TOKEN) =>
    app.request(`/tenants/${id}/visits`, {
      method,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  return { call, calls, lines };
}

describe('the visits of a tenant on the platform API', () => {
  it('takes the key and gives back the site only', async () => {
    const { call, calls, lines } = setup();
    const answer = await call('PUT', { site: 'Example.org ', key: KEY });
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({
      connection: { site: 'example.org', connectedAt: '2026-12-29T12:00:00.000Z' },
    });
    expect(calls).toEqual([{ site: 'example.org', key: KEY }]);
    expect(lines.join()).toContain('example.org');
    expect(lines.join()).not.toContain(KEY);
    expect(await (await call('GET')).json()).toEqual({ connection: null });
    expect(await (await call('DELETE')).json()).toEqual({ connection: null });
  });

  it('refuses a wrong token, an unknown tenant and a key that is no key', async () => {
    const { call, calls } = setup();
    for (const method of ['GET', 'PUT', 'DELETE'])
      expect((await call(method, method === 'PUT' ? {} : undefined, ID, 'wrong')).status).toBe(401);
    const spaced = `${KEY}\nx-other: header`;
    for (const body of [
      { site: 'example.org' },
      { site: 'https://example.org/', key: KEY },
      { site: 'example.org', key: spaced },
    ]) {
      const refused = await call('PUT', body);
      expect(refused.status).toBe(400);
      expect(await refused.text()).not.toContain(KEY);
    }
    expect(calls).toEqual([]);
    const other = '01900000-0000-7000-8000-0000000000a2';
    for (const method of ['GET', 'DELETE'])
      expect((await call(method, undefined, other)).status).toBe(404);
    expect((await call('PUT', { site: 'example.org', key: KEY }, other)).status).toBe(404);
  });
});
