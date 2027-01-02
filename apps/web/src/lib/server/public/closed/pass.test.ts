// The site's half of a view pass (ADR 047 rules 5 and 11) over the memory adapter: the names and
// flags of the cookies, the whole way from the first cookie to a standing pass, the bar it can put
// away, and the paths it may come back to. The locks of the pass itself (once, one minute, five per
// operator) are core's (`visibility/visibility.test.ts`); the admin's half and the browser are the
// e2e flows (`e2e/lib/access`).

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ACCESS,
  Invoker,
  buildRegistry,
  issueSitePassCode,
  systemPrincipal,
  useCases,
} from '@mycel/core';
import { MemoryUnitOfWork, TENANT } from '@mycel/core/testing';
import type { Cookies } from '@sveltejs/kit';
import { RUNTIME_KEY } from '../../../runtime-key.js';
import type { Site } from '../../site.js';
import {
  beginPass,
  enterPass,
  passCookie,
  returnPathOf,
  setTeamBar,
  standingPass,
} from './pass.js';

const site = (form: Site['form']): Site => ({
  tenant: { id: TENANT, slug: 'dicht', name: 'Dicht', defaultLocale: 'nl', locales: ['nl'] },
  form,
  access: { ...DEFAULT_ACCESS, visibility: 'closed' },
});
const host = site('hostname');
const url = new URL('https://dicht.example/_pass');

/** One browser: what `cookies` keeps, by name. */
function browser() {
  const jar = new Map<string, string>();
  const cookies = {
    get: (name: string) => jar.get(name),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  } as unknown as Cookies;
  return { jar, cookies };
}

const holder = globalThis as unknown as Record<symbol, unknown>;
const before = holder[RUNTIME_KEY];
let uow: MemoryUnitOfWork;
let member: string;

beforeEach(async () => {
  uow = new MemoryUnitOfWork();
  holder[RUNTIME_KEY] = { uow };
  member = (
    await new Invoker(buildRegistry(), uow).run(
      useCases.inviteMember,
      systemPrincipal(TENANT, 'test'),
      { email: 'lid@example.org', capabilities: ['content:read'] }
    )
  ).operatorId;
});
afterAll(() => void (holder[RUNTIME_KEY] = before));

const issue = async (state: string) =>
  (await uow.run(systemPrincipal(TENANT, 'test'), (ctx) => issueSitePassCode(ctx, member, state)))!;

describe('the cookies', () => {
  it('are host cookies over HTTPS on a hostname', () => {
    expect(passCookie(host, url, 'x')).toEqual({
      name: '__Host-x',
      options: { path: '/', httpOnly: true, sameSite: 'lax', secure: true },
    });
  });

  it('stay under the site’s own path in the development path form', () => {
    expect(passCookie(site('path'), new URL('http://localhost/dicht'), 'x')).toEqual({
      name: 'x',
      options: { path: '/dicht', httpOnly: true, sameSite: 'lax', secure: false },
    });
  });
});

describe('from start to pass', () => {
  it('ends on the page asked for, with a pass this site honours', async () => {
    const mine = browser();
    const state = await beginPass(mine.cookies, host, url, '/en/about.html?a=1');
    expect(await standingPass(mine.cookies, host, url)).toBeNull();
    expect(await enterPass(mine.cookies, host, url, await issue(state))).toEqual({
      entered: true,
      returnTo: '/en/about.html?a=1',
    });
    expect([...mine.jar.keys()]).toEqual(['__Host-mycel_view']);
    expect(await standingPass(mine.cookies, host, url)).toEqual({ barHidden: false });
  });

  it('remembers the page without a code that works, for a site that is open anyway', async () => {
    const mine = browser();
    await beginPass(mine.cookies, host, url, '/en/about.html?a=1');
    const back = { entered: false, returnTo: '/en/about.html?a=1' };
    expect(await enterPass(mine.cookies, host, url, '')).toEqual(back);
    expect(await enterPass(mine.cookies, host, url, 'made-up')).toEqual(back);
    expect(await standingPass(mine.cookies, host, url)).toBeNull();
  });

  it('is worth nothing in a browser that did not begin, or began itself', async () => {
    const mine = browser();
    const code = await issue(await beginPass(mine.cookies, host, url, '/'));
    const theirs = browser();
    const refused = { entered: false, returnTo: '/' };
    expect(await enterPass(theirs.cookies, host, url, code)).toEqual(refused);
    await beginPass(theirs.cookies, host, url, '/');
    expect(await enterPass(theirs.cookies, host, url, code)).toEqual(refused);
    expect(await standingPass(theirs.cookies, host, url)).toBeNull();
  });

  it('does not take the start cookie, or anything made up, for a pass', async () => {
    const mine = browser();
    await beginPass(mine.cookies, host, url, '/');
    const [secret] = mine.jar.get('__Host-mycel_view_start')!.split('.');
    mine.jar.set('__Host-mycel_view', secret!);
    expect(await standingPass(mine.cookies, host, url)).toBeNull();
  });

  it('puts the bar away and back in this browser alone, and never without a pass', async () => {
    const [mine, theirs, visitor] = [browser(), browser(), browser()];
    for (const { cookies } of [mine, theirs])
      await enterPass(cookies, host, url, await issue(await beginPass(cookies, host, url, '/')));
    const asked = vi.spyOn(uow, 'run');
    await setTeamBar(visitor.cookies, host, url, { hidden: true });
    expect(asked).not.toHaveBeenCalled();
    await setTeamBar(mine.cookies, host, url, { hidden: true });
    expect(await standingPass(mine.cookies, host, url)).toEqual({ barHidden: true });
    expect(await standingPass(theirs.cookies, host, url)).toEqual({ barHidden: false });
    await setTeamBar(mine.cookies, host, url, { hidden: false });
    expect(await standingPass(mine.cookies, host, url)).toEqual({ barHidden: false });
  });
});

describe('the way back', () => {
  it.each([
    [null, '/'],
    ['/nieuws?p=2', '/nieuws?p=2'],
    ['//evil.example/x', '/'],
    ['https://evil.example/', '/'],
    ['/\\evil.example', '/'],
    ['/_pass/enter?code=x', '/'],
  ])('%s goes to %s', (raw, path) => {
    expect(returnPathOf(host, raw)).toBe(path);
  });

  it('stays inside the site in the path form', () => {
    const dev = site('path');
    expect(returnPathOf(dev, '/dicht/nieuws')).toBe('/dicht/nieuws');
    expect(returnPathOf(dev, '/ander/nieuws')).toBe(returnPathOf(dev, null));
  });
});
