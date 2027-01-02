// What the paywall screen makes of a posted form (ADR 050): only what the chosen form uses is
// read, the rest stays as it was stored, and the words of one language leave the others alone.
// What core refuses is `content/paywall/paywall.test.ts`; the screen itself is a browser flow.
import { describe, expect, it } from 'vitest';
import { Paywall } from '@mycel/core';
import { paywallFrom } from './paywall.js';

const [TIER, GONE, FORM] = [1, 2, 3].map((n) => `00000000-0000-4000-8000-00000000000${n}`) as [
  string,
  string,
  string,
];
const posted = (fields: Record<string, string | string[]>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields))
    for (const one of [value].flat()) data.append(name, one);
  return data;
};
const stored = Paywall.parse({
  form: 'hard',
  freeArticles: 7,
  opensWith: 'subscription',
  newsletterFormId: FORM,
  newArticles: { level: 'tier', tierIds: [TIER, GONE], teaser: { blocks: 2 } },
  message: { title: { nl: 'Dag', en: 'Hello' } },
  wall: { body: { nl: 'Voor leden.' } },
});
const all = { tierIds: [TIER, GONE], subscription: true };

describe('the paywall form', () => {
  it('keeps what another form uses, also when its fields came along empty', () => {
    const hidden = { freeArticles: '', opensWith: 'newsletter', 'message-title': '' };
    const next = paywallFrom(
      posted({ form: 'none', ...hidden, newsletterFormId: FORM, 'wall-body': 'Voor leden.' }),
      stored,
      'nl',
      all
    );
    expect(next).toEqual({ ...stored, form: 'none' });
  });
  it('lets go of a stored choice that no longer exists and that the form does not show', () => {
    const next = paywallFrom(posted({ form: 'closable' }), stored, 'nl', {
      tierIds: [TIER],
      subscription: false,
    });
    expect(next).toMatchObject({ opensWith: 'newsletter', newArticles: { tierIds: [TIER] } });
    const none = { tierIds: [], subscription: false };
    expect(paywallFrom(posted({ form: 'closable' }), stored, 'nl', none).newArticles).toBeNull();
  });
  it('reads the number and what opens an article under `metered`, and no number as none', () => {
    const fields = { form: 'metered', opensWith: 'subscription' };
    expect(paywallFrom(posted({ ...fields, freeArticles: '5' }), stored, 'nl', all)).toMatchObject({
      freeArticles: 5,
      opensWith: 'subscription',
    });
    for (const freeArticles of ['', 'vijf', '0', '21', '2.5'])
      expect(
        Paywall.safeParse(paywallFrom(posted({ ...fields, freeArticles }), stored, 'nl', all))
          .success,
        freeArticles
      ).toBe(false);
  });
  it('reads who a new article is for under `hard`, and keeps the teaser a key has set', () => {
    const level = (fields: Record<string, string | string[]>) =>
      paywallFrom(posted({ form: 'hard', ...fields }), stored, 'nl', all).newArticles;
    expect(level({ level: 'members', tierIds: TIER })).toEqual({
      level: 'members',
      teaser: { blocks: 2 },
    });
    expect(level({ level: 'tier', tierIds: [TIER] })).toMatchObject({ tierIds: [TIER] });
    expect(level({ level: 'tier' })).not.toHaveProperty('tierIds');
  });
  it('changes the words of one language, and goes back to the proposal when left empty', () => {
    const next = paywallFrom(
      posted({ form: 'closable', 'message-title': ' ', 'message-body': 'Lees mee.' }),
      stored,
      'nl',
      all
    );
    expect(next.message).toEqual({ title: { en: 'Hello' }, body: { nl: 'Lees mee.' } });
    expect(next.wall).toEqual({});
  });
});
