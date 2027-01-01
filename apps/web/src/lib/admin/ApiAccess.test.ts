// The list of keys as an administrator gets it: a key with an end says when, one past its end says
// so and has nothing left to revoke, and a key without an end shows neither. Its dates are day and
// time in the operator's zone, never the digits of an ISO string.

import { afterEach, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import type { ApiKeyView } from '@mycel/core';
import ApiAccess from './ApiAccess.svelte';

const key: ApiKeyView = {
  id: '01900000-0000-7000-8000-0000000000a1',
  name: 'Sitebouwer',
  prefix: 'mycel_AbCdEf',
  capabilities: ['content:read'],
  role: 'custom',
  createdBy: { kind: 'system', job: 'platform' },
  createdAt: '2026-01-01T10:00:00.000Z',
  lastUsedAt: null,
  expiresAt: null,
  revokedAt: null,
};
const body = (over: Partial<ApiKeyView>, view: { locale?: string; relative?: boolean } = {}) =>
  render(ApiAccess, {
    props: {
      keys: [{ ...key, ...over }],
      roles: [],
      capabilities: [],
      locale: 'nl',
      timeZone: 'Europe/Amsterdam',
      relative: true,
      form: null,
      ...view,
    },
  }).body;
afterEach(() => vi.useRealTimers());

it('shows until when a key works, and offers to revoke only one that still does', () => {
  const open = body({});
  expect(open).toContain('Sleutel intrekken');
  expect(open).not.toMatch(/Werkt tot|Verlopen/);

  const running = body({ expiresAt: new Date(Date.now() + 60_000).toISOString() });
  expect(running).toContain('Werkt tot');
  expect(running).toContain('Sleutel intrekken');
  expect(running).not.toContain('Verlopen');

  const ended = body({ expiresAt: '2026-01-01T11:00:00.000Z' });
  expect(ended).toContain('Verlopen');
  expect(ended).not.toContain('Sleutel intrekken');
});

it('says the day and the time a key was made and last used, in the language and zone of the reader', () => {
  vi.useFakeTimers({ now: new Date('2026-12-29T14:00:00Z') });
  const used = { createdAt: '2026-12-22T13:05:00.000Z', lastUsedAt: '2026-12-28T08:12:00.000Z' };
  const nl = body(used);
  expect(nl).toContain('22 dec, 14:05');
  expect(nl).toContain('gisteren 09:12');
  expect(nl).toContain('28 december 2026 om 09:12');
  const en = body(used, { locale: 'en' });
  expect(en).toContain('22 Dec, 14:05');
  expect(en).toContain('yesterday 09:12');
  expect(body(used, { relative: false })).toContain('28 dec 2026, 09:12');
  expect(nl + en).not.toMatch(/UTC|>[^<]*\d{4}-\d{2}-\d{2}/);
});
