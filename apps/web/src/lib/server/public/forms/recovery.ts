// A native validation POST must never become the document Back tries to load. Bridge only
// the redirect to its first GET in this web process. A shared "last failure" cookie mixes
// tabs, and putting the answers themselves in cookies also imposes a small field limit.
// A restart, expiry or eviction loses the flash and returns to the clean form.
import { randomUUID } from 'node:crypto';
import { redirect, type Cookies } from '@sveltejs/kit';
import type { FormFailureBody } from './form-submit.js';

const key = '_retry';
const seconds = 30;
const budget = 16 * 1024 * 1024;
type Entry = {
  secret: string;
  scope: string;
  body: Buffer;
  expires: number;
  timer: NodeJS.Timeout;
};
const pending = new Map<string, Entry>();
let bytes = 0;

function remove(id: string) {
  const entry = pending.get(id);
  if (!entry) return;
  clearTimeout(entry.timer);
  bytes -= entry.body.length;
  pending.delete(id);
}

function scope(tenant: string, url: URL) {
  return JSON.stringify([tenant, url.origin, url.pathname]);
}

function options(url: URL) {
  return { path: '/', httpOnly: true, secure: url.protocol === 'https:', sameSite: 'lax' as const };
}

export function recover(
  tenant: string,
  url: URL,
  cookies: Pick<Cookies, 'get' | 'set' | 'delete'>,
  failure: FormFailureBody
): never {
  const id = randomUUID();
  const secret = randomUUID();
  const body = Buffer.from(JSON.stringify(failure));
  // The web request limit is 512 KiB. Bound aggregate memory even during bursts.
  while ((bytes + body.length > budget || pending.size >= 1024) && pending.size)
    remove(pending.keys().next().value!);
  const timer = setTimeout(() => remove(id), seconds * 1000);
  timer.unref();
  pending.set(id, {
    secret,
    scope: scope(tenant, url),
    body,
    expires: Date.now() + seconds * 1000,
    timer,
  });
  bytes += body.length;
  cookies.set('retry_' + id, secret, { ...options(url), maxAge: seconds });
  const query = new URLSearchParams(url.search);
  query.set(key, id);
  redirect(303, '?' + query);
}

export function takeRecovery(
  tenant: string,
  url: URL,
  cookies: Pick<Cookies, 'get' | 'set' | 'delete'>
): FormFailureBody | null {
  const id = url.searchParams.get(key);
  if (id === null) return null;
  const entry = pending.get(id);
  if (
    !entry ||
    entry.expires <= Date.now() ||
    entry.scope !== scope(tenant, url) ||
    cookies.get('retry_' + id) !== entry.secret
  ) {
    const clean = new URL(url);
    clean.searchParams.delete(key);
    redirect(303, clean.pathname + clean.search);
  }
  remove(id);
  cookies.delete('retry_' + id, options(url));
  return JSON.parse(entry.body.toString()) as FormFailureBody;
}
