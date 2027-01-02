// The paywall setting in memory (ADR 050): how a new article starts, what a form needs before it
// can be chosen, that changing it opens and closes nothing, and that no closed text appears in any
// public read whatever the form. The matrix of readers and teasers per form is
// ../access/projection.test.ts; the row, its tenant boundary and two writers at once are
// packages/db/src/site-settings.test.ts; the rights of a real key are
// packages/api/src/tenants/platform-key.test.ts.

import { beforeEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { Invoker } from '../../invoke.js';
import { anonymousPrincipal, systemPrincipal } from '../../principal.js';
import { MemoryUnitOfWork, TENANT, expectCode, principal } from '../../testing/index.js';
import { buildRegistry, useCases } from '../../use-cases.js';
import { ContentDocument } from '../model.js';
import {
  DEFAULT_PAYWALL,
  PAYWALL_FORMS,
  Paywall,
  articleReadBy,
  newArticleAccess,
} from './model.js';

const UNKNOWN = '01900000-0000-7000-8000-00000000dead';
const SECRET = 'SENTINEL-CLOSED';

const text = (id: string, t: string) => ({
  id,
  type: 'rich-text' as const,
  version: 1 as const,
  props: {
    content: {
      nl: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] },
    },
  },
});
const heading = (id: string, t: string) => ({
  id,
  type: 'heading' as const,
  version: 1 as const,
  props: { text: { nl: t } },
});
const wall = { id: 'wall', type: 'paywall' as const, version: 1 as const, props: {} };

describe('the paywall setting', () => {
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  const admin = systemPrincipal(TENANT, 'test');
  const visitor = anonymousPrincipal(TENANT, ['content:read']);

  beforeEach(() => {
    uow = new MemoryUnitOfWork();
    invoker = new Invoker(buildRegistry(), uow);
  });

  const stored = () => invoker.run(useCases.getPaywall, admin, {});
  const set = async (paywall: z.input<typeof Paywall>, by = admin) =>
    invoker.run(useCases.updatePaywall, by, { baseVersion: (await stored()).version, paywall });
  const signupForm = async () =>
    (await invoker.run(useCases.createForm, admin, { kind: 'signup' })).id;
  const tier = (slug: string, over: object = {}) =>
    invoker.run(useCases.createAccessTier, admin, {
      slug,
      name: { nl: slug },
      kind: 'paid',
      prices: { month: 500 },
      signupPath: '/word-lid',
      ...over,
    });
  const create = (over: Record<string, unknown> = {}) =>
    invoker.run(useCases.createItem, admin, {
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
  const accessOf = async (over?: Record<string, unknown>) =>
    (await create(over)).revision.document.access;
  const publish = async (over: Record<string, unknown> = {}) => {
    const { item, revision } = await create(over);
    await invoker.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
    return item;
  };
  const HARD = { form: 'hard', newArticles: { level: 'members' } } as const;

  it('starts every site at `none`, with open articles', async () => {
    expect(await stored()).toMatchObject({ version: 0, value: DEFAULT_PAYWALL });
    expect(DEFAULT_PAYWALL).toMatchObject({ form: 'none', opensWith: 'newsletter' });
    expect(await accessOf()).toEqual({ level: 'public', teaser: 'lead' });
  });

  it('closes a new article that names no access under `hard`, and only under `hard`', async () => {
    const t = await tier('vrienden');
    const newArticles = { level: 'tier' as const, tierIds: [t.id], teaser: 'lead' as const };
    for (const form of PAYWALL_FORMS) {
      await set({ form, newArticles });
      expect([form, await accessOf()]).toEqual([
        form,
        form === 'hard' ? newArticles : { level: 'public', teaser: 'lead' },
      ]);
    }
  });

  it('leaves what the input names, and starts a page and a newsletter edition open', async () => {
    await set(HARD);
    expect(await accessOf({ access: { level: 'public' } })).toMatchObject({ level: 'public' });
    const open = { level: 'public', teaser: 'lead' };
    expect(await accessOf({ profile: 'edition' })).toEqual(open);
    expect(await accessOf({ type: 'page' })).toEqual(open);
  });

  it('puts the access on the article: a later save and a copy keep it, whatever the form', async () => {
    await set(HARD);
    const { item, revision } = await create();
    await set({ form: 'none' });
    const saved = await invoker.run(useCases.updateItem, admin, {
      itemId: item.id,
      baseRevisionId: revision.id,
      document: { ...revision.document, title: { nl: 'Anders' } } as never,
    });
    expect(saved.revision.document.access).toEqual({ level: 'members', teaser: 'lead' });
    const copy = await invoker.run(useCases.duplicateItem, admin, { itemId: item.id });
    expect(copy.revision.document.access).toEqual({ level: 'members', teaser: 'lead' });
  });

  it('never puts the whole text of a new article in front of the wall', () => {
    const hard = Paywall.parse({
      form: 'hard',
      newArticles: { level: 'members', teaser: { blocks: 2 } },
    });
    const teaser = (...blocks: unknown[]) =>
      newArticleAccess(hard, { type: 'article' }, blocks as never).teaser;
    const [a, b, c] = [heading('a', 'A'), heading('b', 'B'), heading('c', 'C')];
    expect(teaser(a, b, c)).toEqual({ blocks: 2 });
    expect(teaser(a, b)).toEqual({ blocks: 1 });
    expect(teaser(a)).toBe('lead');
    expect(teaser()).toBe('lead');
    // Where the editor placed the boundary wins.
    expect(teaser(a, wall, b, c)).toBe('marker');
  });

  it('refuses a paywall block in an article that starts open, as before', async () => {
    await expectCode(create({ blocks: [wall] }), 'invalid_input', 'content.access.paywall-without');
  });

  it('takes `paywall: false` on an open article only', async () => {
    const out = (await create({ paywall: false })).revision.document;
    expect(out).toMatchObject({ paywall: false, access: { level: 'public' } });
    const closed = { paywall: false, access: { level: 'members' } };
    await expectCode(create(closed), 'invalid_input', 'content.paywall.on-closed');
    await set(HARD);
    await expectCode(create({ paywall: false }), 'invalid_input', 'content.paywall.on-closed');
    // On a page it has no meaning, and `true` is the absence of the field.
    await expectCode(create({ type: 'page', paywall: false }), 'invalid_input');
    await expectCode(create({ paywall: true }), 'invalid_input');
  });

  it('refuses a form that lacks what it needs, and never `none`', async () => {
    const refused = (paywall: z.input<typeof Paywall>, message: string) =>
      expectCode(set(paywall), 'invalid_input', message);
    await refused({ form: 'hard' }, 'site.paywall.new-articles.required');
    await refused(
      { form: 'hard', newArticles: { level: 'tier' } },
      'content.access.tier-ids-required'
    );
    await refused(
      { form: 'hard', newArticles: { level: 'tier', tierIds: [UNKNOWN] } },
      'content.reference.tier-unknown'
    );
    await refused({ form: 'closable' }, 'site.paywall.offer.required');
    await refused({ form: 'metered', newsletterFormId: UNKNOWN }, 'content.reference.form-unknown');
    const petition = await invoker.run(useCases.createForm, admin, { kind: 'petition' });
    await refused(
      { form: 'metered', newsletterFormId: petition.id },
      'site.paywall.newsletter-form.not-signup'
    );
    for (const freeArticles of [0, 21, 1.5])
      await expectCode(set({ form: 'none', freeArticles }), 'invalid_input');
    expect((await stored()).version).toBe(0);
    await set({ form: 'none', newsletterFormId: UNKNOWN, opensWith: 'subscription' });
  });

  it('takes `subscription` only with a tier that sells and says where', async () => {
    const newsletterFormId = await signupForm();
    const paywall = { form: 'metered', opensWith: 'subscription', newsletterFormId } as const;
    const refused = () =>
      expectCode(set(paywall), 'invalid_input', 'site.paywall.subscription.required');
    await refused();
    await tier('gratis', { kind: 'free', prices: {} });
    await tier('zonder-prijs', { prices: {} });
    await tier('zonder-pagina', { signupPath: null });
    await refused();
    await tier('vrienden');
    // The probe cannot take a payment: allowed, and the admin says what it means (rule 8).
    expect((await set(paywall)).value).toMatchObject(paywall);
  });

  it('counts a newsletter, a subscription or a closed article as something to offer', async () => {
    const soft = { form: 'closable' } as const;
    const refused = () => expectCode(set(soft), 'invalid_input', 'site.paywall.offer.required');
    await publish();
    await create({ access: { level: 'members' } });
    await refused(); // An unpublished closed article gives a reader nothing to sign in for.
    await publish({ access: { level: 'members' } });
    await set(soft);
    await set({ form: 'metered', newsletterFormId: await signupForm(), freeArticles: 5 });
    expect((await stored()).value).toMatchObject({ form: 'metered', freeArticles: 5 });
  });

  it('is changed at a known version with `content:publish`, and read with `content:read`', async () => {
    const holder = (...capabilities: string[]) =>
      principal({ capabilities: capabilities as never });
    await set(HARD, holder('content:read', 'content:publish'));
    const editor = holder('content:read', 'content:write');
    await expectCode(set({ form: 'none' }, editor), 'forbidden');
    expect((await invoker.run(useCases.getPaywall, editor, {})).value.form).toBe('hard');
    const stale = { baseVersion: 0, paywall: { form: 'none' as const } };
    await expectCode(invoker.run(useCases.updatePaywall, admin, stale), 'conflict');
    await expectCode(invoker.run(useCases.getPaywall, visitor, {}), 'forbidden');
  });

  /** Every public read that lists or shows an item, as a visitor gets it. */
  const publicReads = async (slug: string) => {
    const run = (name: string, input: unknown) =>
      invoker.call(visitor, name, input).then((answer) => [name, answer] as const);
    return [
      await run('content.published.get', { type: 'article', slug }),
      await run('content.published.list', {}),
      await run('content.feed.get', { locale: 'nl' }),
      await run('content.published.find', { q: 'titel', locale: 'nl' }),
      await run('content.overview.get', { props: { limit: '6' }, locale: 'nl' }),
    ];
  };

  it('shows no closed text in any public read, and changes no published article, in every form', async () => {
    const t = await tier('vrienden');
    const newArticles = { level: 'tier' as const, tierIds: [t.id] };
    await set({ form: 'hard', newArticles });
    // One that `hard` closed, and one that stands open beside it.
    const closed = await publish({
      title: { nl: 'Titel besloten' },
      blocks: [text('voor', 'Voor de muur.'), wall, text('achter', SECRET)],
    });
    const open = await publish({
      title: { nl: 'Titel open' },
      access: { level: 'public' },
      blocks: [text('open', 'Open tekst.')],
    });
    const items = async () => [
      await invoker.run(useCases.getItem, admin, { itemId: closed.id }),
      await invoker.run(useCases.getItem, admin, { itemId: open.id }),
    ];
    const before = { items: await items(), reads: await publicReads(closed.slug) };
    expect(before.items[0]!.revision.document.access).toMatchObject(newArticles);
    for (const form of [...PAYWALL_FORMS, ...[...PAYWALL_FORMS].reverse()]) {
      await set({ form, newArticles });
      const reads = await publicReads(closed.slug);
      for (const [name, answer] of reads)
        expect(JSON.stringify(answer), `${name} with ${form}`).not.toContain(SECRET);
      expect({ items: await items(), reads }, form).toEqual(before);
      const whole = await invoker.run(useCases.getPublished, visitor, {
        type: 'article',
        slug: open.slug,
      });
      expect([whole.gate, whole.blocks.length], form).toEqual([null, 1]);
    }
  });

  describe('closing and opening an existing article (rule 3)', () => {
    const article = (over: object = {}) => {
      const doc = ContentDocument.parse({
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Stuk' },
        blocks: [text('een', 'Een.'), heading('twee', 'Twee')],
        ...over,
      });
      if (doc.type !== 'article') throw new Error('an article');
      return doc;
    };
    const members = { level: 'members', teaser: { blocks: 5 } } as const;

    it('closes for who the site chose, always with text behind the wall, and drops `paywall: false`', () => {
      const closed = articleReadBy(article({ paywall: false }), 'closed', members);
      expect(closed.access).toEqual({ level: 'members', teaser: { blocks: 1 } });
      expect(closed).not.toHaveProperty('paywall');
      expect(articleReadBy(article(), 'closed', null).access).toEqual({
        level: 'members',
        teaser: 'lead',
      });
    });
    it('opens and closes around a paywall block, each time a document the model takes', () => {
      const marked = article({
        blocks: [text('een', 'Een.'), wall, text('twee', 'Twee.')],
        access: { level: 'tier', tierIds: [UNKNOWN], teaser: 'marker' },
      });
      const open = articleReadBy(marked, 'open', null);
      expect(open.access).toEqual({ level: 'public', teaser: 'marker' });
      const again = articleReadBy(open, 'closed', members);
      expect(again.access).toEqual({ level: 'members', teaser: 'marker' });
      for (const doc of [open, again]) expect(ContentDocument.safeParse(doc).success).toBe(true);
    });
    it('leaves alone what is so already, with its own readers, and an edition', () => {
      const own = article({ access: { level: 'tier', tierIds: [UNKNOWN], teaser: 'lead' } });
      expect(articleReadBy(own, 'closed', members)).toBe(own);
      const edition = article({ profile: 'edition' });
      expect(articleReadBy(edition, 'closed', members)).toBe(edition);
    });
  });

  it('says what a message can offer now beside the setting', async () => {
    const now = async () => (await stored()).available;
    expect(await now()).toEqual({ newsletter: true, subscription: null });
    const { id } = await tier('vrienden');
    expect(await now()).toEqual({
      newsletter: true,
      subscription: { tierId: id, payable: false },
    });
  });
});
