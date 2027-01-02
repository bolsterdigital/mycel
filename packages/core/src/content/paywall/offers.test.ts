// What the message on an open article has to offer now (ADR 050 rule 8), read again on every page:
// each offer disappears when its form, its tier, the hoster's switch or the last closed article
// does, and nothing is left of the message when nothing works. That the setting refuses a form
// without an offer is paywall.test.ts.

import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../../invoke.js';
import { anonymousPrincipal, systemPrincipal } from '../../principal.js';
import { MemoryUnitOfWork, TENANT } from '../../testing/index.js';
import { buildRegistry, useCases } from '../../use-cases.js';
import { paywallNewsletter, paywallOffers } from './offers.js';

describe('the offers of a paywall', () => {
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  const admin = systemPrincipal(TENANT, 'test');
  const visitor = anonymousPrincipal(TENANT, ['content:read', 'forms:read']);

  beforeEach(() => {
    uow = new MemoryUnitOfWork();
    invoker = new Invoker(buildRegistry(), uow);
  });

  const offers = (as = visitor) => uow.run(as, paywallOffers);
  const set = async (paywall: object) =>
    invoker.run(useCases.updatePaywall, admin, {
      baseVersion: (await invoker.run(useCases.getPaywall, admin, {})).version,
      paywall: paywall as never,
    });
  const article = async (over: object = {}) => {
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Titel' },
        lead: { nl: 'De lead.' },
        blocks: [],
        ...over,
      } as never,
    });
    const at = { itemId: item.id, locale: 'nl' };
    await invoker.run(useCases.publishItem, admin, { ...at, revisionId: revision.id });
    return { ...at, slug: item.slug };
  };
  const signupForm = () => invoker.run(useCases.createForm, admin, { kind: 'signup' });
  const tier = (slug: string, over: object = {}) =>
    invoker.run(useCases.createAccessTier, admin, {
      slug,
      name: { nl: slug },
      kind: 'paid',
      prices: { month: 500 },
      signupPath: `/${slug}`,
      ...over,
    });

  it('gives the newsletter alone on a site with nothing else, and only under a soft form', async () => {
    const form = await signupForm();
    for (const [name, soft] of [
      ['none', false],
      ['closable', true],
      ['metered', true],
    ] as const) {
      await set({ form: name, newsletterFormId: form.id });
      const now = await offers();
      expect(now !== null, name).toBe(soft);
      if (now) expect(now).toMatchObject({ subscription: null, signin: false });
      if (now) expect(now.newsletter?.id).toBe(form.id);
      // The wall on a closed article offers it under every form.
      expect((await uow.run(visitor, paywallNewsletter))?.id).toBe(form.id);
    }
  });

  it('gives no newsletter where the hoster has not switched mailing on', async () => {
    await set({ form: 'closable', newsletterFormId: (await signupForm()).id });
    const without = { ...visitor, entitlements: { 'mailing.enabled': false } } as never;
    expect(await offers(without)).toBeNull();
    expect(await uow.run(without, paywallNewsletter)).toBeNull();
  });

  it('gives the first tier that sells, its prices and where, and signing in beside it', async () => {
    await tier('tweede', { order: 2 });
    await tier('eerste', { order: 1, prices: { month: 300, year: 3000 } });
    await tier('zonder-prijs', { order: 0, prices: {} });
    await set({ form: 'metered', opensWith: 'subscription' });
    expect(await offers()).toMatchObject({
      newsletter: null,
      subscription: { path: '/eerste', prices: { month: 300, year: 3000 }, payable: false },
      signin: true,
    });
  });

  it('gives signing in while a closed article is published, and no message after that', async () => {
    await article();
    const closed = await article({ access: { level: 'members' } });
    await set({ form: 'closable' });
    expect(await offers()).toMatchObject({ newsletter: null, subscription: null, signin: true });
    await invoker.run(useCases.unpublishItem, admin, {
      itemId: closed.itemId,
      locale: closed.locale,
    });
    expect(await offers()).toBeNull();
  });

  it('says on the public article that it keeps the message off, and nothing on any other', async () => {
    const read = (slug: string) =>
      invoker.run(useCases.getPublished, visitor, { type: 'article', slug });
    const off = await article({ paywall: false });
    expect(await read(off.slug)).toMatchObject({ paywall: false });
    expect(await read((await article()).slug)).not.toHaveProperty('paywall');
  });
});
