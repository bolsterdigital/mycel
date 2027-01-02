// The message on an open article as a page gets it (ADR 050 rules 2, 6 and 8): which offer is the
// button, what stands under it, which words are in the page and which wait for the limit, and
// when the form itself stands in the message. Which offers there are is core's
// (`content/paywall/offers.test.ts`).
import { describe, expect, it } from 'vitest';
import { Paywall, type FormDefinition, type PaywallOffers } from '@mycel/core';
import type { Site } from '../../site.js';
import { messageOf } from './message.js';

const site = {
  tenant: { id: 't', slug: 'krant', name: 'Krant', defaultLocale: 'nl', locales: ['nl', 'en'] },
  form: 'path',
} as unknown as Site;
const field = (name: string, type: string, over: object = {}) => ({
  id: name,
  name,
  type,
  label: { nl: name },
  required: true,
  ...over,
});
const form = (...fields: object[]) =>
  ({
    id: 'f1',
    kind: 'signup',
    list: 'nieuws',
    submitLabel: {},
    thankYou: {},
    fields,
  }) as unknown as FormDefinition;
const short = form(field('email', 'email'), field('akkoord', 'consent'));
const subscription = { path: '/word-lid', prices: { month: 500, year: 5000 }, payable: true };

const message = (paywall: object, offers: Partial<PaywallOffers> = {}, locale = 'nl') =>
  messageOf(
    site,
    {
      paywall: Paywall.parse({ form: 'closable', ...paywall }),
      newsletter: short,
      subscription,
      signin: true,
      ...offers,
    },
    { id: 'i1', here: '/articles/een' },
    locale,
    null
  );
const plain = (text: string | undefined) => text?.replace(/\s/g, ' ');

describe('the message on an open article', () => {
  it('puts the newsletter first, with its form in place, and the subscription under it', () => {
    const { primary, others, signup } = message({});
    expect(primary?.href).toMatch(/\/_forms\/f1\?from=%2Farticles%2Feen$/);
    expect(signup).toMatchObject({ formId: 'f1', page: '/articles/een' });
    expect(signup?.action).toMatch(/\/_forms\/f1\/message$/);
    expect(others.map((o) => plain(o.label))).toEqual(['Word lid vanaf € 5 per maand', 'Log in']);
  });

  it('offers signing in on top at the limit, and under the line where one can close it', () => {
    const reader = /\/reader\?from=%2Farticles%2Feen$/;
    const closable = message({});
    expect(closable.strip).toBeNull();
    expect(closable.others.at(-1)?.href).toMatch(reader);
    const metered = message({ form: 'metered' });
    expect(metered.strip?.href).toMatch(reader);
    expect(metered.others.map((o) => o.href)).toEqual([expect.stringMatching(/\/word-lid$/)]);
  });

  it('turns that around where only a subscription opens the article, and says so', () => {
    const { primary, others, signup } = message({ form: 'metered', opensWith: 'subscription' });
    expect(primary?.href).toMatch(/\/word-lid$/);
    expect(signup).toBeNull();
    expect(others).toEqual([
      expect.objectContaining({ lead: 'De nieuwsbrief opent dit artikel niet.' }),
    ]);
  });

  it('never says "become a member" while nobody can', () => {
    const closed = { subscription: { ...subscription, payable: false } };
    expect(message({}, closed).others[0]!.label).toBe('Bekijk het abonnement');
    const waits = message({ form: 'metered', opensWith: 'subscription' }, closed);
    expect(waits.limit?.body).toContain('Volgende maand');
  });

  it('keeps the words of the limit apart from those in the page', () => {
    expect(message({}).limit).toBeNull();
    const own = { title: { nl: 'Genoeg gelezen' } };
    const metered = message({ form: 'metered', freeArticles: 3, message: own });
    expect(metered.title).toBe('Fijn dat je leest');
    expect(metered.limit).toMatchObject({ title: 'Genoeg gelezen' });
    expect(message({ form: 'metered', freeArticles: 3 }).limit?.title).toBe(
      'Je 3 gratis artikelen van deze maand zijn op'
    );
    expect(message({ message: own }).title).toBe('Genoeg gelezen');
  });

  it('links to the page of a form that asks for more than an address', () => {
    for (const longer of [
      form(field('email', 'email'), field('naam', 'text'), field('akkoord', 'consent')),
      form(field('email', 'email')),
    ]) {
      const { primary, signup } = message({}, { newsletter: longer });
      expect(signup).toBeNull();
      expect(primary?.href).toContain('/_forms/f1');
    }
  });

  it('makes signing in the button where nothing else is offered', () => {
    const { primary, others, strip } = message({}, { newsletter: null, subscription: null });
    expect(primary).toMatchObject({ label: 'Log in' });
    expect([others, strip]).toEqual([[], null]);
  });

  it('speaks the language of the page', () => {
    const { primary, others } = message({}, {}, 'en');
    expect(primary?.href).toContain('/en/_forms/f1');
    expect(plain(others[0]!.label)).toBe('Become a member from €5 per month');
  });
});
