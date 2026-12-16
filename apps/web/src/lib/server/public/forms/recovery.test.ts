import { isRedirect, type Cookies } from '@sveltejs/kit';
import { expect, it, vi } from 'vitest';
import { recover, takeRecovery } from './recovery.js';

const page = new URL('https://one.example/en/contact?page=2');
function jar() {
  const values = new Map<string, string>();
  return {
    get: (name: string) => values.get(name),
    set: (name: string, value: string) => values.set(name, value),
    delete: (name: string) => values.delete(name),
  } satisfies Pick<Cookies, 'get' | 'set' | 'delete'>;
}
function location(fn: () => unknown) {
  try {
    fn();
  } catch (e) {
    if (!isRedirect(e)) throw e;
    expect(e.status).toBe(303);
    return new URL(e.location, page);
  }
  throw Error('Expected redirect');
}
function post(cookies: Pick<Cookies, 'get' | 'set' | 'delete'>, formId: string) {
  return location(() =>
    recover('one', page, cookies, {
      formId,
      errors: [],
      message: null,
      values: { name: 'private answer' },
    })
  );
}

it('keeps concurrent corrections separate and releases each once to its originating visitor and site', () => {
  const cookies = jar();
  const first = post(cookies, 'first');
  const second = post(cookies, 'second');
  expect(first.searchParams.get('page')).toBe('2');
  expect([...first.searchParams.keys()]).toEqual(['page', '_retry']);
  for (const [tenant, url, visitor] of [
    ['one', first, jar()],
    ['two', first, cookies],
    ['one', new URL('/nl/contact' + first.search, page), cookies],
    ['one', new URL(first.href.replace('one.example', 'two.example')), cookies],
  ] as const)
    location(() => takeRecovery(tenant, url, visitor));
  expect(takeRecovery('one', second, cookies)?.formId).toBe('second');
  expect(takeRecovery('one', first, cookies)).toMatchObject({
    formId: 'first',
    values: { name: 'private answer' },
  });
  expect(location(() => takeRecovery('one', first, cookies)).href).toBe(page.href);
});
it('expires an abandoned redirect even with its cookie', () => {
  vi.useFakeTimers();
  try {
    const cookies = jar();
    const target = post(cookies, 'first');
    vi.advanceTimersByTime(31000);
    expect(location(() => takeRecovery('one', target, cookies)).href).toBe(page.href);
  } finally {
    vi.useRealTimers();
  }
});
