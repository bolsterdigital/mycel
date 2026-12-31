// The list of keys as an administrator gets it: a key with an end says when, one past its end says
// so and has nothing left to revoke, and a key without an end shows neither.

import { expect, it } from 'vitest';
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
const body = (over: Partial<ApiKeyView>) =>
  render(ApiAccess, {
    props: { keys: [{ ...key, ...over }], roles: [], capabilities: [], locale: 'nl', form: null },
  }).body;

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
