// A closed site over the memory adapter (ADR 047): the two layers, the right that only going
// public needs, and the view pass with its three locks (one use, one minute, the browser that
// began), its bound per operator, its end with the membership and the bar its holder can put away.
// `packages/db/src/visibility/` holds Postgres to the same pass and to the cascade; which routes a
// closed site refuses is `apps/web/src/lib/server/public/closed/`.

import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_ACCESS, type EntitlementsDocument } from '../entitlements/model.js';
import { Invoker } from '../invoke.js';
import { anonymousPrincipal, systemPrincipal } from '../principal.js';
import { FakeClock, MemoryUnitOfWork, TENANT, expectCode, principal } from '../testing/index.js';
import { planTenant } from '../tenants/platform.js';
import { memoryPlatform } from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { siteIsOpen } from './model.js';
import {
  SITE_PASSES_PER_OPERATOR,
  SITE_PASS_CODE_TTL_MS,
  SITE_PASS_TTL_MS,
  issueSitePassCode,
  redeemSitePassCode,
  setSitePassBar,
  standingSitePass,
  startSitePass,
} from './pass.js';

let clock: FakeClock;
let uow: MemoryUnitOfWork;
let invoker: Invoker;

beforeEach(() => {
  clock = new FakeClock(new Date('2027-01-04T09:00:00Z'));
  uow = new MemoryUnitOfWork({ clock });
  invoker = new Invoker(buildRegistry(), uow);
});

const without = (document: EntitlementsDocument) =>
  uow.store.setAccess(TENANT, { entitlements: document });
const admin = () => systemPrincipal(TENANT, 'test', uow.store.accessOf(TENANT));

describe('visibility of a site', () => {
  it('is open only with both the right and the setting', () => {
    const allowed = DEFAULT_ACCESS.entitlements;
    const refused = { ...allowed, public_site: false };
    expect(siteIsOpen({ entitlements: allowed, visibility: 'public' })).toBe(true);
    expect(siteIsOpen({ entitlements: allowed, visibility: 'closed' })).toBe(false);
    expect(siteIsOpen({ entitlements: refused, visibility: 'public' })).toBe(false);
  });

  it('closes and opens again, and the access every front loads follows', async () => {
    expect(await invoker.run(useCases.getSiteVisibility, admin(), {})).toEqual({
      visibility: 'public',
      allowed: true,
      open: true,
    });
    await invoker.run(useCases.updateSiteVisibility, admin(), { visibility: 'closed' });
    expect(siteIsOpen(uow.store.accessOf(TENANT))).toBe(false);
    await invoker.run(useCases.updateSiteVisibility, admin(), { visibility: 'public' });
    expect(siteIsOpen(uow.store.accessOf(TENANT))).toBe(true);
  });

  it('refuses to go public without the right, and still closes', async () => {
    without({ public_site: false });
    await expectCode(
      invoker.run(useCases.updateSiteVisibility, admin(), { visibility: 'public' }),
      'limit_exceeded'
    );
    expect(
      await invoker.run(useCases.updateSiteVisibility, admin(), { visibility: 'closed' })
    ).toMatchObject({ allowed: false, open: false });
  });

  it('is an administrator’s setting', async () => {
    await expectCode(
      invoker.run(
        useCases.updateSiteVisibility,
        principal({ capabilities: ['content:read', 'content:publish'] }),
        { visibility: 'closed' }
      ),
      'forbidden'
    );
  });

  it('starts public unless creation says closed, and refuses another word', () => {
    const draft = { slug: 'proef', name: 'Proef', locales: ['nl'] };
    expect(planTenant(draft, memoryPlatform).visibility).toBe('public');
    expect(planTenant({ ...draft, visibility: 'closed' }, memoryPlatform).visibility).toBe(
      'closed'
    );
    expect(() => planTenant({ ...draft, visibility: 'hidden' }, memoryPlatform)).toThrow(
      /visibility/
    );
  });
});

describe('view pass', () => {
  const visitor = () => anonymousPrincipal(TENANT, []);
  let member: string;

  beforeEach(async () => {
    member = (
      await invoker.run(useCases.inviteMember, admin(), {
        email: 'lid@example.org',
        capabilities: ['content:read'],
      })
    ).operatorId;
  });
  const issue = (state: string) => uow.run(admin(), (ctx) => issueSitePassCode(ctx, member, state));
  const redeem = (code: string, secret: string) =>
    uow.run(visitor(), (ctx) => redeemSitePassCode(ctx, code, secret));
  const standing = (token: string) => uow.run(visitor(), (ctx) => standingSitePass(ctx, token));
  const stands = async (token: string) => (await standing(token)) !== null;
  async function pass() {
    const { secret, state } = await startSitePass();
    return (await redeem((await issue(state))!, secret))!.token;
  }

  it('works once, in the browser that began', async () => {
    const mine = await startSitePass();
    const theirs = await startSitePass();
    const code = (await issue(mine.state))!;
    expect(await redeem(code, theirs.secret)).toBeNull();
    const made = await redeem(code, mine.secret);
    expect(await stands(made!.token)).toBe(true);
    expect(await redeem(code, mine.secret)).toBeNull();
    expect(await stands(code)).toBe(false);
  });

  it('gives a code one minute and a pass twelve hours', async () => {
    const { secret, state } = await startSitePass();
    const late = (await issue(state))!;
    clock.advance(SITE_PASS_CODE_TTL_MS);
    expect(await redeem(late, secret)).toBeNull();
    const token = await pass();
    clock.advance(SITE_PASS_TTL_MS - 1);
    expect(await stands(token)).toBe(true);
    clock.advance(1);
    expect(await stands(token)).toBe(false);
  });

  it('keeps a bounded number per operator, the newest', async () => {
    const tokens: string[] = [];
    for (let i = 0; i <= SITE_PASSES_PER_OPERATOR; i++) {
      tokens.push(await pass());
      clock.advance(1000);
    }
    expect(await Promise.all(tokens.map(stands))).toEqual([
      false,
      ...tokens.slice(1).map(() => true),
    ]);
  });

  it('ends with the membership, and nobody else gets a code', async () => {
    const token = await pass();
    await invoker.run(useCases.removeMember, admin(), { operatorId: member });
    expect(await stands(token)).toBe(false);
    expect(await issue((await startSitePass()).state)).toBeNull();
  });

  it('puts the bar away on one pass and brings it back, while that pass stands', async () => {
    const hide = (token: string, hidden: boolean) =>
      uow.run(visitor(), (ctx) => setSitePassBar(ctx, token, { hidden }));
    const mine = await pass();
    const elsewhere = await pass();
    expect(await standing(mine)).toEqual({ barHidden: false });
    await hide(mine, true);
    await hide('made-up', true);
    expect(await Promise.all([mine, elsewhere].map(standing))).toEqual([
      { barHidden: true },
      { barHidden: false },
    ]);
    await hide(mine, false);
    expect(await standing(mine)).toEqual({ barHidden: false });
    clock.advance(SITE_PASS_TTL_MS);
    await hide(mine, true);
    expect(await standing(mine)).toBeNull();
  });

  it('is there for a suspended site, and refuses a state that is no hash', async () => {
    uow.store.setAccess(TENANT, { status: 'suspended' });
    expect(await stands(await pass())).toBe(true);
    expect(await issue('not-a-hash')).toBeNull();
  });
});
