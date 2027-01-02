// What the team's bar gets under which page (ADR 047 rule 11), over the memory adapter: nothing and
// no question for a visitor, nothing for a pass that ended or whose holder put the bar away, and for
// the rest the address on screen as the admin asks for it. The pass is `pass.test.ts`; where that
// address leads is `content/address/edit-links.test.ts`; the bar on the page is the e2e flow
// (`e2e/lib/access/team-bar.ts`).

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_ACCESS,
  Invoker,
  SITE_PASS_TTL_MS,
  buildRegistry,
  issueSitePassCode,
  systemPrincipal,
  useCases,
} from '@mycel/core';
import { FakeClock, MemoryUnitOfWork, TENANT, memoryPlatform } from '@mycel/core/testing';
import type { Cookies, RequestEvent } from '@sveltejs/kit';
import { RUNTIME_KEY } from '../../../runtime-key.js';
import type { Site } from '../../site.js';
import { teamBar } from './bar.js';
import { beginPass, enterPass, setTeamBar } from './pass.js';

const ADMIN = `${memoryPlatform.platformOrigin}/admin/otterdam`;
const PAGE = '/(public)/[tenant]/[[locale=locale]]/[...path]';
const site = (form: Site['form']): Site => ({
  tenant: { id: TENANT, slug: 'otterdam', name: 'O', defaultLocale: 'nl', locales: ['nl', 'en'] },
  form,
  access: DEFAULT_ACCESS,
});

const holder = globalThis as unknown as Record<symbol, unknown>;
const before = holder[RUNTIME_KEY];
const system = systemPrincipal(TENANT, 'test');
let clock: FakeClock;
let uow: MemoryUnitOfWork;
let member: string;

beforeEach(async () => {
  clock = new FakeClock(new Date('2027-01-04T09:00:00Z'));
  uow = new MemoryUnitOfWork({ clock });
  holder[RUNTIME_KEY] = { uow, platform: memoryPlatform };
  const invited = { email: 'lid@example.org', capabilities: ['content:read' as const] };
  const invoker = new Invoker(buildRegistry(), uow);
  member = (await invoker.run(useCases.inviteMember, system, invited)).operatorId;
});
afterAll(() => void (holder[RUNTIME_KEY] = before));

/** One browser on `address` of an open site; `enter` gets it a pass, as a member does. */
function visit(address: string, route: string | null = PAGE, form: Site['form'] = 'hostname') {
  const jar = new Map<string, string>();
  const cookies = {
    get: (name: string) => jar.get(name),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  } as unknown as Cookies;
  const url = new URL(address, 'https://otterdam.example');
  const at = site(form);
  const enter = async () => {
    const state = await beginPass(cookies, at, url, '/');
    const code = await uow.run(system, (ctx) => issueSitePassCode(ctx, member, state));
    expect(await enterPass(cookies, at, url, code!)).toMatchObject({ entered: true });
  };
  /** A request of its own each time, as its `locals` are. */
  const bar = async () => {
    const locals: App.Locals = {};
    const event = { locals, cookies, url, route: { id: route } } as unknown as RequestEvent;
    return { bar: await teamBar(event, at), pass: locals.pass };
  };
  return { jar, enter, bar, hide: () => setTeamBar(cookies, at, url, { hidden: true }) };
}

describe('the team’s bar', () => {
  it('is not there for a visitor, who costs the database no question', async () => {
    const run = vi.spyOn(uow, 'run');
    expect(await visit('/over-ons').bar()).toEqual({ bar: null, pass: null });
    expect(run).not.toHaveBeenCalled();
  });

  it('leads a pass holder to the edit screen of the address on screen, and back after hiding', async () => {
    const mine = visit('/en/over-ons?p=2');
    await mine.enter();
    expect(await mine.bar()).toEqual({
      bar: {
        admin: ADMIN,
        edit: `${ADMIN}/edit?path=%2Fen%2Fover-ons`,
        hide: '/_pass/hide',
        back: '/en/over-ons?p=2',
      },
      pass: { barHidden: false },
    });
  });

  it('is away once its holder hid it, and the page stays this browser’s own', async () => {
    const mine = visit('/over-ons');
    await mine.enter();
    await mine.hide();
    expect(await mine.bar()).toEqual({ bar: null, pass: { barHidden: true } });
  });

  it('is gone when the pass is, or when the cookie never was one', async () => {
    const mine = visit('/over-ons');
    await mine.enter();
    clock.advance(SITE_PASS_TTL_MS);
    expect(await mine.bar()).toEqual({ bar: null, pass: null });
    const other = visit('/over-ons');
    other.jar.set('__Host-mycel_view', 'made-up');
    expect(await other.bar()).toEqual({ bar: null, pass: null });
  });

  it.each([
    ['/', PAGE, true],
    ['/people/sam', '/(public)/[tenant]/[[locale=locale]]/people/[slug]', true],
    ['/sections/stad', '/(public)/[tenant]/[[locale=locale]]/sections/[slug]', true],
    ['/podcasts/onder-water', '/(public)/[tenant]/[[locale=locale]]/podcasts/[slug]', true],
    ['/podcasts', '/(public)/[tenant]/[[locale=locale]]/podcasts', false],
    ['/search?q=x', '/(public)/[tenant]/[[locale=locale]]/search', false],
    ['/donation/secret', '/(public)/[tenant]/[[locale=locale]]/donation/[token]', false],
    ['/reader', '/(public)/[tenant]/reader', false],
  ])('on %s offers the edit screen only where there is one', async (address, route, editable) => {
    const mine = visit(address, route);
    await mine.enter();
    const { bar } = await mine.bar();
    expect(bar).toMatchObject({ admin: ADMIN });
    expect(bar!.edit !== null).toBe(editable);
    if (!editable) expect(JSON.stringify(bar!.edit)).not.toContain('secret');
  });

  it('names the address without the site’s own prefix in the path form', async () => {
    const mine = visit('/otterdam/en/over-ons', PAGE, 'path');
    await mine.enter();
    expect((await mine.bar()).bar).toMatchObject({
      edit: `${ADMIN}/edit?path=%2Fen%2Fover-ons`,
      hide: '/otterdam/_pass/hide',
      back: '/otterdam/en/over-ons',
    });
    const home = visit('/otterdam', PAGE, 'path');
    await home.enter();
    expect((await home.bar()).bar).toMatchObject({ edit: `${ADMIN}/edit?path=%2F` });
  });
});
