// The token is the only thing that stands before `/platform/*`: a hoster may reach the routes over
// a private network with no proxy in front that adds a check of its own. So every route the app
// really has is asked without the token, taken from the app itself: a route somebody adds tomorrow
// is in here without this file changing. No database, and a store that fails when it is touched.

import { expect, it } from 'vitest';
import { Invoker, buildRegistry } from '@mycel/core';
import { MemoryUnitOfWork } from '@mycel/core/testing';
import { createApp } from './app.js';
import type { PlatformStore } from './platform.js';

const TOKEN = 'platform-routes-token-0123456789abcdef';
const ID = '01900000-0000-7000-8000-0000000000a1';

const touched: string[] = [];
const store = new Proxy({} as PlatformStore, {
  get(_, name) {
    touched.push(String(name));
    throw new Error(`the store was reached for ${String(name)}`);
  },
});
const app = createApp({
  invoker: new Invoker(buildRegistry(), new MemoryUnitOfWork()),
  authenticate: async () => null,
  platform: { token: TOKEN, store },
});

const routes = app.routes
  .filter((r) => r.path.startsWith('/platform'))
  .flatMap(({ method, path }) =>
    (method === 'ALL' ? ['GET', 'POST'] : [method]).map(
      (m) => [m, path.replace(/:\w+/g, ID).replace(/\*$/, 'nothing-here')] as const
    )
  );

const refused: Record<string, Record<string, string>> = {
  'no token': {},
  'a wrong token': { authorization: `Bearer ${TOKEN.slice(0, -1)}` },
  'the token in another scheme': { authorization: `Basic ${TOKEN}` },
  'the token in another header': { 'x-api-key': TOKEN },
};

it('finds the routes it is about', () => {
  expect(routes).toContainEqual(['POST', `/platform/tenants/${ID}/starter`]);
  expect(routes.length).toBeGreaterThan(20);
});

it.each(routes)('%s %s asks for the token before anything else', async (method, path) => {
  for (const [what, headers] of Object.entries(refused)) {
    const answer = await app.request(path, {
      method,
      headers: { 'content-type': 'application/json', ...headers },
      ...(method === 'GET' ? {} : { body: '{' }),
    });
    expect(answer.status, what).toBe(401);
  }
  expect((await app.request(`${path}?token=${TOKEN}`, { method })).status).toBe(401);
  expect(touched).toEqual([]);
});
