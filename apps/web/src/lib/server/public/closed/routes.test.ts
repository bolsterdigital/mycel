// A closed site is closed unless a route is named (ADR 047 rules 3 and 4), held against the route
// files on disk: every route a site's address can reach is asked as a visitor with every method,
// form posts included, and only the list below may pass. A new public route therefore fails
// nowhere and is closed; opening one means naming it here too, in sight of its review.

import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ACCESS } from '@mycel/core';
import type { RequestEvent } from '@sveltejs/kit';
import type { Site } from '../../site.js';
import { closedSite } from './gate.js';

const OPEN = [
  '/(public)/[tenant]/_mail/[file]',
  '/(public)/[tenant]/_pass',
  '/(public)/[tenant]/_pass/enter',
  '/(public)/[tenant]/confirm',
  '/(public)/[tenant]/confirm/[outcome]',
  '/(public)/[tenant]/media/[id]/[variant]',
  '/(public)/[tenant]/my-giving/[token]',
  '/(public)/[tenant]/unsubscribe',
  '/(public)/[tenant]/unsubscribe/one-click',
  '/.well-known/security.txt',
];
const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'];

const ROOT = fileURLToPath(new URL('../../../../routes', import.meta.url));
/** Every route id with a page or an endpoint, outside the admin and its previews. */
const routes = readdirSync(ROOT, { recursive: true, encoding: 'utf8' })
  .filter((file) => /(^|\/)\+(server\.ts|page\.svelte|page\.server\.ts)$/.test(file))
  .map((file) => `/${dirname(file)}`.replace(/^\/\.$/, '/'))
  .filter((id) => !/^\/\((admin|preview)\)/.test(id));
const ids = [...new Set(routes)].sort();

const site = (over: Partial<Site['access']>): Site => ({
  tenant: {
    id: '01900000-0000-7000-8000-00000000aaaa',
    slug: 'dicht',
    name: 'Geheime naam',
    defaultLocale: 'nl',
    locales: ['nl'],
  },
  form: 'hostname',
  access: { ...DEFAULT_ACCESS, ...over },
});

function visit(
  id: string | null,
  method = 'GET',
  headers: Record<string, string> = {},
  query = 'q=1'
) {
  const url = new URL(`https://dicht.example/een/pad?${query}`);
  const locals: App.Locals = {};
  const event = {
    url,
    locals,
    route: { id },
    request: new Request(url, { method, headers }),
    cookies: { get: () => undefined },
  } as unknown as RequestEvent;
  return { event, locals };
}

const closed = site({ visibility: 'closed' });

describe('a closed site, for a visitor', () => {
  it('knows the route files', () => {
    expect(ids.length).toBeGreaterThan(30);
    for (const id of OPEN) expect(existsSync(join(ROOT, id)), id).toBe(true);
  });

  it.each(METHODS)('answers %s on every route but the named ones with the page', async (method) => {
    const passed: string[] = [];
    for (const id of ids) {
      const { event, locals } = visit(id, method);
      const answer = await closedSite(event, closed);
      if (!answer) {
        passed.push(id);
        expect(locals.closed).toBe('open-route');
      } else expect([id, answer.status]).toEqual([id, 403]);
    }
    expect(passed).toEqual(OPEN);
  });

  // The hook answers Markdown from the address, whatever the route: a page may be called
  // `unsubscribe`.
  it.each(['GET', 'HEAD'])('answers %s for Markdown on no route at all', async (method) => {
    for (const id of ids) {
      const { event, locals } = visit(id, method, {}, 'format=md');
      expect([id, (await closedSite(event, closed))?.status]).toEqual([id, 403]);
      expect(locals.closed).toBeUndefined();
    }
  });

  it('answers an address without a route the same way', async () => {
    const { event } = visit(null);
    expect((await closedSite(event, closed))?.status).toBe(403);
  });

  it('is closed as well when only the right is off', async () => {
    const entitlements = { ...DEFAULT_ACCESS.entitlements, public_site: false };
    const { event } = visit('/(public)/[tenant]/robots.txt');
    expect((await closedSite(event, site({ entitlements })))?.status).toBe(403);
  });

  it('does nothing on an open site', async () => {
    const { event, locals } = visit(null);
    expect(await closedSite(event, site({}))).toBeNull();
    expect(locals.closed).toBeUndefined();
  });
});

describe('the fixed page', () => {
  const page = async (method: string, language: string) => {
    const { event } = visit(null, method, { 'accept-language': language });
    return (await closedSite(event, closed))!;
  };

  it('shows nothing of the site, is kept by nobody and speaks the visitor’s language', async () => {
    const nl = await page('GET', 'nl');
    const html = await nl.text();
    expect(html).toContain('<html lang="nl"');
    expect(html).not.toMatch(/Geheime naam|dicht/i);
    expect(nl.headers.get('cache-control')).toBe('no-store');
    expect(nl.headers.get('x-robots-tag')).toBe('noindex');
    expect(await (await page('GET', 'en-GB')).text()).toContain('<html lang="en"');
  });

  it('allows its one style by nonce and no script', async () => {
    const answer = await page('GET', 'nl');
    const csp = answer.headers.get('content-security-policy')!;
    const nonce = /style-src 'nonce-([^']+)'/.exec(csp)![1]!;
    expect(csp).toContain("default-src 'none'");
    expect(await answer.text()).toContain(`<style nonce="${nonce}">`);
  });

  it('comes back to the page that was asked for, and not to where a form was posted', async () => {
    expect(await (await page('GET', 'nl')).text()).toContain(
      `href="/_pass?return=${encodeURIComponent('/een/pad?q=1')}"`
    );
    expect(await (await page('POST', 'nl')).text()).toContain('href="/_pass"');
  });
});
