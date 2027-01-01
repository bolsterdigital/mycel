import { describe, expect, it } from 'vitest';
import { ContentDocument, ContentDocumentInput } from '@mycel/core';
import {
  actorLabel,
  valuesFromForm,
  documentFrom,
  keepOrder,
  valuesOf,
  withAssigned,
  withoutLocales,
  type FormValues,
} from './content-admin.js';

const prose = (id: string, text: Record<string, string>) => ({
  id,
  type: 'rich-text',
  version: 1,
  props: {
    content: Object.fromEntries(
      Object.entries(text).map(([l, t]) => [
        l,
        { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] },
      ])
    ),
  },
});

const article = ContentDocument.parse({
  type: 'article',
  title: { nl: 'Verslag', en: 'Report' },
  defaultLocale: 'nl',
  locales: ['nl', 'en'],
  blocks: [prose('b1', { nl: 'Tekst', en: 'Text' })],
  seo: {
    title: { nl: 'Zoektitel' },
    noindex: true,
    canonical: 'https://example.org/x',
    imageId: '01900000-0000-7000-8000-0000000000e2',
  },
  featuredImageId: '01900000-0000-7000-8000-0000000000e1',
  access: { level: 'members', teaser: { blocks: 1 } },
  lead: { nl: 'Kern' },
  authorIds: ['01900000-0000-7000-8000-000000000001'],
  tags: ['wonen', 'huur'],
  corrections: [{ date: '2026-10-01', text: { nl: 'Gecorrigeerd', en: 'Corrected' } }],
});

const page = ContentDocument.parse({
  type: 'page',
  title: { nl: 'Over ons' },
  defaultLocale: 'nl',
  locales: ['nl'],
  blocks: [],
});

// #86: a page with everything the Content and Featured tabs set.
const featuredPage = ContentDocument.parse({
  ...page,
  locales: ['nl', 'en'],
  title: { nl: 'Over ons', en: 'About us' },
  lead: { nl: 'Wie we zijn.' },
  heroImageId: '01900000-0000-7000-8000-0000000000e4',
  featured: { title: { en: 'Who we are' }, description: { nl: 'Kort over ons.' } },
});

// An event page with every detail.
const eventPage = ContentDocument.parse({
  ...featuredPage,
  profile: 'event',
  event: {
    startsAt: '2026-12-05T20:00',
    endsAt: '2026-12-05T22:00',
    location: { nl: 'Buurthuis', en: 'Community centre' },
    onlineUrl: 'https://example.org/live',
  },
});

describe('an event page in the form', () => {
  it('reads the times as typed, one locale’s place over the others, and keeps a form without them', () => {
    const v = {
      ...valuesOf(eventPage),
      eventStartsAt: '2026-12-06T19:30',
      eventEndsAt: '',
      'eventLocation.nl': 'Stadhuis',
    };
    expect(documentFrom(eventPage, v, '2026-11-16', 'nl')).toMatchObject({
      profile: 'event',
      event: {
        startsAt: '2026-12-06T19:30',
        location: { nl: 'Stadhuis', en: 'Community centre' },
      },
    });
    expect(documentFrom(eventPage, v, '2026-11-16', 'nl')).not.toHaveProperty('event.endsAt');
    const {
      eventStartsAt: _s,
      eventEndsAt: _e,
      eventOnlineUrl: _o,
      ...without
    } = valuesOf(eventPage);
    expect(documentFrom(eventPage, without, '2026-11-16')).toHaveProperty(
      'event',
      eventPage.type === 'page' ? eventPage.event : null
    );
    const emptied = {
      ...valuesOf(page),
      eventStartsAt: '',
      eventEndsAt: '',
      eventOnlineUrl: '',
    };
    const bare = ContentDocument.parse({ ...page, profile: 'event' });
    expect(documentFrom(bare, emptied, '2026-11-16')).not.toHaveProperty('event');
  });
});

describe.each([
  { part: 'prefooter', box: 'noPrefooter' },
  { part: 'announcement', box: 'noAnnouncement' },
])('the switch of the $part in the form', ({ part, box }) => {
  it('switches it off where the box is ticked, and keeps the choice of a form without it', () => {
    const shown = { ...valuesOf(page), [`${part}Shown`]: '1' };
    const off = documentFrom(page, { ...shown, [box]: 'on' }, '2026-11-16');
    expect(off).toHaveProperty(part, false);
    const hidden = ContentDocument.parse(off);
    expect(valuesOf(hidden)[box]).toBe('on');
    expect(documentFrom(hidden, shown, '2026-11-16')).not.toHaveProperty(part);
    expect(documentFrom(hidden, valuesOf(page), '2026-11-16')).toHaveProperty(part, false);
  });
});

describe('the dossiers in the form (MY-260)', () => {
  const [a, b, c] = ['a', 'b', 'c'].map((n) => `00000000-0000-4000-8000-00000000000${n}`) as [
    string,
    string,
    string,
  ];
  const day = '2026-11-19';
  it('saves the ticked dossiers in their stored order, new ones after, and the box switch', () => {
    const member = ContentDocument.parse({ ...page, dossiers: [{ itemId: b }, { itemId: a }] });
    expect(valuesOf(member).dossierIds).toEqual([b, a]);
    const shown = { ...valuesOf(member), dossiersShown: '1' };
    const saved = documentFrom(
      member,
      { ...shown, dossierIds: [a, c, b], noDossierBox: 'on' },
      day
    );
    expect(saved.dossiers).toEqual([{ itemId: b }, { itemId: a }, { itemId: c }]);
    expect(saved).toHaveProperty('showDossier', false);
    const none = documentFrom(member, { ...shown, dossierIds: [] }, day);
    expect(none).not.toHaveProperty('dossiers');
    expect(none).not.toHaveProperty('showDossier');
  });

  it('drops only the id of the remove button, and keeps all of it on a form without the field', () => {
    const member = ContentDocument.parse({
      ...page,
      dossiers: [{ itemId: a }, { itemId: b }],
      showDossier: false,
    });
    const shown = { ...valuesOf(member), dossiersShown: '1', dropDossier: a };
    expect(documentFrom(member, shown, day).dossiers).toEqual([{ itemId: b }]);
    const { dossierIds: _d, noDossierBox: _n, ...without } = valuesOf(member);
    const kept = documentFrom(member, without, day);
    expect(kept.dossiers).toEqual(member.dossiers);
    expect(kept).toHaveProperty('showDossier', false);
  });
});

describe("an article's newsletter in the form", () => {
  const today = '2026-11-17';
  it('turns on with a list and a subject that starts as the title, per shown locale', () => {
    const shown = { ...valuesOf(article), emailShown: '1', emailOn: 'on', emailList: 'nieuws' };
    const on = documentFrom(article, shown, today, 'en');
    expect(on).toHaveProperty('delivery', {
      web: true,
      email: { listId: 'nieuws', subject: { en: 'Report' } },
    });
    // The other locale keeps its subject; a typed one is kept as typed.
    const stored = ContentDocument.parse(
      documentFrom(article, { ...shown, 'emailSubject.nl': 'Nieuwsbrief' }, today, 'nl')
    );
    const values = valuesOf(stored);
    expect(values).toMatchObject({ emailOn: 'on', emailList: 'nieuws' });
    expect(documentFrom(stored, { ...values, emailShown: '1' }, today, 'en')).toHaveProperty(
      'delivery.email.subject',
      { nl: 'Nieuwsbrief', en: 'Report' }
    );
  });

  it('turns off without the box, and keeps the choice of a form without the panel', () => {
    const on = ContentDocument.parse(
      documentFrom(
        article,
        { ...valuesOf(article), emailShown: '1', emailOn: 'on', emailList: 'nieuws' },
        today,
        'nl'
      )
    );
    const values: Record<string, string | string[]> = { ...valuesOf(on), emailShown: '1' };
    expect(values['emailOn']).toBe('on');
    delete values['emailOn'];
    expect(documentFrom(on, values, today, 'nl')).toHaveProperty('delivery', { web: true });
    delete values['emailShown'];
    expect(documentFrom(on, values, today, 'nl')).toHaveProperty('delivery.email.listId', 'nieuws');
  });
});

describe('documentFrom(valuesOf(doc))', () => {
  it('gives the same document back, blocks included', () => {
    for (const doc of [article, page, featuredPage, eventPage])
      expect(ContentDocument.parse(documentFrom(doc, valuesOf(doc), '2026-10-23'))).toEqual(doc);
  });

  it('replaces only the fields of the form and keeps the blocks', () => {
    const v: FormValues = { ...valuesOf(article), 'title.en': 'New report', 'seoTitle.nl': '' };
    const out = ContentDocumentInput.parse(documentFrom(article, v, '2026-10-23'));
    expect(out.title).toEqual({ nl: 'Verslag', en: 'New report' });
    expect(out.seo.title).toBeUndefined();
    expect(out.blocks).toEqual(article.blocks);
  });

  it('reads the hero alt where the form showed it, per locale, and drops it with the image (#99)', () => {
    const shown: FormValues = { ...valuesOf(featuredPage), heroAltShown: '1' };
    expect(shown).not.toHaveProperty('heroDecorative');
    // Ticked: decorative, whatever the field holds.
    // The box removes the text, also what stands in the field.
    expect(
      documentFrom(
        featuredPage,
        { ...shown, heroDecorative: 'on', 'heroAlt.nl': 'Het team' },
        '2026-11-01',
        'nl'
      ).heroAlt
    ).toBeUndefined();
    // Unticked: the shown locale from the form, the other kept.
    const described = { ...featuredPage, heroAlt: { en: 'The team' } };
    const v: FormValues = { ...valuesOf(described), heroAltShown: '1', 'heroAlt.nl': 'Het team' };
    expect(v.heroDecorative).toBeUndefined();
    expect(documentFrom(described, v, '2026-11-01', 'nl').heroAlt).toEqual({
      nl: 'Het team',
      en: 'The team',
    });
    // No text anywhere is decorative (#158): the description line says so, so the form no longer
    // sends `{}` for core to refuse. Core still refuses `{}` from the API and MCP (model.test.ts).
    expect('heroAlt' in documentFrom(featuredPage, shown, '2026-11-01', 'nl')).toBe(false);
    const nlOnly = { ...featuredPage, heroAlt: { nl: 'Het team' } };
    expect(
      'heroAlt' in
        documentFrom(
          nlOnly,
          { ...valuesOf(nlOnly), heroAltShown: '1', 'heroAlt.nl': '' },
          '2026-11-01',
          'nl'
        )
    ).toBe(false);
    // Emptied in one of two locales: the other keeps its text, so this one stays open.
    const both = { ...featuredPage, heroAlt: { nl: 'Het team', en: 'The team' } };
    const emptied = { ...valuesOf(both), heroAltShown: '1', 'heroAlt.nl': '' };
    expect(documentFrom(both, emptied, '2026-11-01', 'nl').heroAlt).toEqual({ en: 'The team' });
    // The box removes every locale, whatever the field holds.
    expect(
      'heroAlt' in
        documentFrom(
          both,
          { ...emptied, 'heroAlt.nl': 'Het team', heroDecorative: 'on' },
          '2026-11-01',
          'nl'
        )
    ).toBe(false);
    // A form without the fields keeps the alt; no image, no alt.
    expect(documentFrom(described, valuesOf(described), '2026-11-01').heroAlt).toEqual(
      described.heroAlt
    );
    expect(
      'heroAlt' in documentFrom(described, { ...v, heroImageId: '' }, '2026-11-01', 'nl')
    ).toBe(false);
  });

  it('keeps no stored hero alt for a different image, only text typed over it (MY-110 B3)', () => {
    const other = '01900000-0000-7000-8000-0000000000e5';
    const described = { ...featuredPage, heroAlt: { nl: 'Het team', en: 'The team' } };
    const v: FormValues = { ...valuesOf(described), heroAltShown: '1', heroImageId: other };
    // Untouched text described the old picture: the new one is decorative until described.
    expect(documentFrom(described, v, '2026-11-01', 'nl').heroAlt).toBeUndefined();
    // Typed over in the locale on screen: that locale only, the other has to be described again.
    expect(
      documentFrom(described, { ...v, 'heroAlt.nl': 'Het plein' }, '2026-11-01', 'nl').heroAlt
    ).toEqual({ nl: 'Het plein' });
    // A form without the box (no JavaScript, the image just chosen) keeps nothing either.
    const { heroAltShown: _shown, ...bare } = v;
    expect(documentFrom(described, bare, '2026-11-01', 'nl').heroAlt).toBeUndefined();
    // The same image keeps its description.
    expect(
      documentFrom(described, { ...v, heroImageId: described.heroImageId! }, '2026-11-01', 'nl')
        .heroAlt
    ).toEqual(described.heroAlt);
  });

  it('reads the header layout of an article: cover stored, the default absent (#105)', () => {
    const covered = ContentDocument.parse({ ...article, presentation: { header: 'cover' } });
    expect(valuesOf(article).headerLayout).toBe('standard');
    expect(valuesOf(covered).headerLayout).toBe('cover');
    const chosen = { ...valuesOf(article), headerLayout: 'cover' };
    expect(documentFrom(article, chosen, '2026-11-01')).toMatchObject({
      presentation: { header: 'cover' },
    });
    const back = { ...valuesOf(covered), headerLayout: 'standard' };
    expect(documentFrom(covered, back, '2026-11-01')).not.toHaveProperty('presentation');
    // A form without the choice keeps it; a page has no such field.
    const { headerLayout: _layout, ...without } = valuesOf(covered);
    expect(documentFrom(covered, without, '2026-11-01')).toMatchObject({
      presentation: { header: 'cover' },
    });
    expect(valuesOf(page).headerLayout).toBe('standard');
  });

  it('reads a page header: split with its button, kept without the choice (MY-287)', () => {
    const target = '01900000-0000-7000-8000-0000000000f1';
    const chosen = {
      ...valuesOf(page),
      headerLayout: 'split',
      'headerActionLabel.nl': 'Word actief',
      headerActionTarget: target,
      headerActionUrl: '',
    };
    const split = documentFrom(page, chosen, '2026-11-23', 'nl');
    expect(split).toMatchObject({
      presentation: {
        header: 'split',
        action: { label: { nl: 'Word actief' }, target: { kind: 'item', itemId: target } },
      },
    });
    const stored = ContentDocument.parse(split);
    expect(valuesOf(stored)).toMatchObject({
      headerLayout: 'split',
      'headerActionLabel.nl': 'Word actief',
      headerActionTarget: target,
    });
    // An address instead of an item, and no button at all.
    expect(
      documentFrom(
        page,
        { ...chosen, headerActionTarget: 'url', headerActionUrl: 'https://example.org/doe-mee' },
        '2026-11-23',
        'nl'
      ).presentation
    ).toMatchObject({ action: { target: { kind: 'url', url: 'https://example.org/doe-mee' } } });
    expect(
      documentFrom(
        page,
        { ...chosen, 'headerActionLabel.nl': '', headerActionTarget: '' },
        '2026-11-23',
        'nl'
      ).presentation
    ).toEqual({ header: 'split' });
    // Back to standard is absent; a form without the choice keeps what is stored.
    expect(
      documentFrom(stored, { ...valuesOf(stored), headerLayout: 'standard' }, '2026-11-23')
    ).not.toHaveProperty('presentation');
    const { headerLayout: _layout, ...without } = valuesOf(stored);
    expect(documentFrom(stored, without, '2026-11-23').presentation).toEqual(stored.presentation);
  });

  it('reads a page layout beside its header, each kept without its choice (MY-392)', () => {
    const v = valuesOf(page);
    expect(v.pageLayout).toBe('reading');
    expect(documentFrom(page, v, '2026-12-24')).not.toHaveProperty('presentation');
    const framed = ContentDocument.parse(
      documentFrom(page, { ...v, pageLayout: 'frame', headerLayout: 'cover' }, '2026-12-24')
    );
    expect(framed).toMatchObject({ presentation: { header: 'cover', layout: 'frame' } });
    expect(valuesOf(framed).pageLayout).toBe('frame');
    const { pageLayout: _layout, ...without } = valuesOf(framed);
    expect(
      documentFrom(framed, { ...without, headerLayout: 'standard' }, '2026-12-24')
    ).toMatchObject({ presentation: { layout: 'frame' } });
    const { headerLayout: _header, ...noHeader } = valuesOf(framed);
    expect(
      documentFrom(framed, { ...noHeader, pageLayout: 'reading' }, '2026-12-24')
    ).toMatchObject({ presentation: { header: 'cover' } });
    expect(valuesOf(article)).not.toHaveProperty('pageLayout');
  });

  it('takes both images from their pickers: an id, none, or kept when the form has no picker', () => {
    const photo = '01900000-0000-7000-8000-0000000000e3';
    const chosen = documentFrom(
      page,
      { ...valuesOf(page), featuredImageId: photo, shareImageId: '' },
      '2026-10-23'
    );
    expect(chosen.featuredImageId).toBe(photo);
    expect(chosen.seo.imageId).toBeUndefined();
    const cleared = documentFrom(
      article,
      { ...valuesOf(article), featuredImageId: '', shareImageId: '' },
      '2026-10-23'
    );
    expect('featuredImageId' in cleared).toBe(false);
    expect(cleared.seo.imageId).toBeUndefined();
    const { featuredImageId: _f, shareImageId: _s, ...withoutPickers } = valuesOf(article);
    const kept = documentFrom(article, withoutPickers, '2026-10-23');
    expect(kept.featuredImageId).toBe(article.featuredImageId);
    expect(kept.seo.imageId).toBe(article.seo.imageId);
  });

  it('binds a crop to one use of the image and discards it on replacement or reset', () => {
    const mediaId = '01900000-0000-7000-8000-0000000000e3';
    const draft = ContentDocument.parse({
      ...page,
      heroImageId: mediaId,
      featuredImageId: undefined,
      heroPlacement: { mediaId, framing: { mode: 'manual', point: { x: 0.5, y: 0.24 } } },
      featuredPlacement: { mediaId, wide: { mode: 'full' } },
    });
    const values = {
      ...valuesOf(draft),
      'heroPlacement.shown': 'on',
      'featuredPlacement.shown': 'on',
    };
    const read = (extra: Record<string, string>) =>
      documentFrom(draft, { ...values, ...extra }, '2026-11-23');
    const reset = read({ 'heroPlacement.reset': 'on' });
    expect(reset.heroPlacement).toBeUndefined();
    expect(reset.featuredPlacement).toEqual(draft.featuredPlacement);
    const auto = read({ 'heroPlacement.framing.mode': 'auto' });
    expect(auto.heroPlacement?.framing).toEqual({ mode: 'auto' });
    expect(read({ heroImageId: '01900000-0000-7000-8000-0000000000e4' })).not.toHaveProperty(
      'heroPlacement'
    );
    expect(() => read({ 'heroPlacement.framing.y': '101' })).toThrow('invalid image placement');
  });

  it('takes the lead, hero and featured texts on a page, and drops an empty featured (#86)', () => {
    const v = valuesOf(featuredPage);
    expect(v).toMatchObject({
      'lead.nl': 'Wie we zijn.',
      heroImageId: featuredPage.heroImageId,
      'featuredTitle.en': 'Who we are',
      'featuredDescription.nl': 'Kort over ons.',
    });
    const cleared = documentFrom(
      featuredPage,
      {
        ...v,
        'lead.nl': '',
        heroImageId: '',
        'featuredTitle.en': '',
        'featuredDescription.nl': ' ',
      },
      '2026-10-30'
    );
    expect('lead' in cleared || 'heroImageId' in cleared || 'featured' in cleared).toBe(false);
    const changed = documentFrom(
      featuredPage,
      { ...v, 'featuredDescription.nl': '', 'featuredDescription.en': 'In short.' },
      '2026-10-30'
    );
    expect(changed.featured).toEqual({
      title: { en: 'Who we are' },
      description: { en: 'In short.' },
    });
  });

  it('reads the chosen tiers where the form showed them, and only for a tier item', () => {
    const a = '01900000-0000-7000-8000-0000000000a1';
    const b = '01900000-0000-7000-8000-0000000000a2';
    const tiered = ContentDocument.parse({
      ...article,
      access: { level: 'tier', tierIds: [a], teaser: 'lead' },
    });
    expect(valuesOf(tiered).tierIds).toEqual([a]);
    const shown: FormValues = { ...valuesOf(tiered), tiersShown: '1' };
    expect(documentFrom(tiered, { ...shown, tierIds: [a, b] }, '2026-11-17').access).toEqual({
      level: 'tier',
      tierIds: [a, b],
      teaser: 'lead',
    });
    // None ticked is no `tierIds`: core refuses that for a tier item by name.
    expect(documentFrom(tiered, { ...shown, tierIds: [] }, '2026-11-17').access).toEqual({
      level: 'tier',
      teaser: 'lead',
    });
    // Another level drops the tiers; a form without the boxes keeps the stored ones.
    expect(
      documentFrom(tiered, { ...shown, level: 'members', tierIds: [a] }, '2026-11-17').access
    ).toEqual({ level: 'members', teaser: 'lead' });
    expect(documentFrom(tiered, { ...valuesOf(tiered), tierIds: [] }, '2026-11-17').access).toEqual(
      tiered.access
    );
    expect(valuesFromForm(new FormData()).tierIds).toEqual([]);
  });

  it('keeps the access when the form has no access fields', () => {
    const v = valuesOf(article);
    for (const key of ['level', 'teaser', 'teaserBlocks']) delete v[key];
    v['title.nl'] = 'Nieuwe titel';
    const doc = documentFrom(article, v, '2026-10-30');
    expect(doc.access).toEqual(article.access);
    expect(doc.title).toEqual({ nl: 'Nieuwe titel', en: 'Report' });
  });

  it('preserves legacy edits, separates profile overrides and resets one choice', () => {
    const save = (base: ContentDocument, changes: Record<string, string>) =>
      ContentDocument.parse(documentFrom(base, { ...valuesOf(base), ...changes }, '2026-11-24'));
    const legacy = ContentDocument.parse({ ...article, presentation: { header: 'cover' } });
    expect(save(legacy, { 'title.nl': 'Correctie' }).presentation).toEqual({ header: 'cover' });
    const long = save(legacy, {
      articleProfile: 'longread',
      'profile.longread.header': 'standard',
      'profile.longread.readingTime': 'hide',
    });
    const post = save(long, { articleProfile: 'post', 'profile.post.authors': 'portraits' });
    const back = save(post, { articleProfile: 'longread', 'profile.longread.readingTime': '' });
    expect(back.presentation).toEqual({
      profile: 'longread',
      overrides: { post: { authors: 'portraits' }, longread: { header: 'standard' } },
    });
  });

  it('clears only the displayed series translation and preserves series through other forms', () => {
    const base = ContentDocument.parse({ ...article, series: { nl: 'Te voet', en: 'On foot' } });
    const values = valuesOf(base);
    expect(documentFrom(base, { ...values, 'series.nl': '' }, '2026-12-12', 'nl')).toMatchObject({
      series: { en: 'On foot' },
    });
    const { 'series.nl': nl, 'series.en': en, ...other } = values;
    expect([nl, en]).toEqual(['Te voet', 'On foot']);
    expect(documentFrom(base, other, '2026-12-12', 'nl')).toMatchObject({
      series: { nl: 'Te voet', en: 'On foot' },
    });
    expect(
      documentFrom(base, { ...values, 'series.nl': '', 'series.en': '' }, '2026-12-12')
    ).not.toHaveProperty('series');
  });

  it('adds a correction with today as its default date', () => {
    const v = { ...valuesOf(article), 'correctionText.nl': 'Naam hersteld' };
    const out = documentFrom(article, v, '2026-10-23');
    expect(out.type === 'article' && out.corrections.at(-1)).toEqual({
      date: '2026-10-23',
      text: { nl: 'Naam hersteld' },
    });
  });

  it('keeps an open article out of the paywall message, until it is closed (ADR 050 rule 4)', () => {
    const out = (level: string) =>
      ContentDocumentInput.parse(
        documentFrom(
          {
            ...article,
            paywall: false,
            access: { level: 'public', teaser: 'lead' },
          } as ContentDocument,
          { ...valuesOf(article), level, teaser: 'lead', tiersShown: '1', tierIds: [] },
          '2026-10-23'
        )
      );
    expect(out('public')).toMatchObject({ paywall: false });
    expect(out('members')).not.toHaveProperty('paywall');
  });

  it('removes a dropped locale everywhere, blocks included', () => {
    const v = { ...valuesOf(article), locales: ['nl'] };
    const out = ContentDocumentInput.parse(documentFrom(article, v, '2026-10-23'));
    expect(out.locales).toEqual(['nl']);
    expect(Object.keys(out.title)).toEqual(['nl']);
    expect(JSON.stringify(out)).not.toContain('"en"');
  });
});

// A title-only save once posted the authors in directory order and lost the ones beyond the
// directory's first page, the section too.
describe('authors and section on a save', () => {
  const [a, b, c, d] = [1, 2, 3, 4].map((n) => `01900000-0000-7000-8000-00000000000${n}`) as [
    string,
    string,
    string,
    string,
  ];
  const doc = ContentDocument.parse({ ...article, authorIds: [b, a, c], sectionIds: [d] });

  it('keeps the order of the document when the form posts another', () => {
    const v = { ...valuesOf(doc), authorIds: [a, b, c] };
    const out = documentFrom(doc, v, '2026-10-23');
    expect(out.type === 'article' && [out.authorIds, out.sectionIds]).toEqual([[b, a, c], [d]]);
  });

  it('writes the first section and keeps the ones the form does not show', () => {
    const three = ContentDocument.parse({ ...article, sectionIds: [a, b, c] });
    const saved = (sectionId?: string) => {
      const v = { ...valuesOf(three), ...(sectionId === undefined ? {} : { sectionId }) };
      const out = documentFrom(three, v, '2026-10-23');
      return out.type === 'article' && out.sectionIds;
    };
    expect(valuesOf(three).sectionId).toBe(a);
    expect(saved()).toEqual([a, b, c]);
    expect(saved(d)).toEqual([d, b, c]);
    // One it already had further on moves to the front; none leaves the others.
    expect(saved(c)).toEqual([c, b]);
    expect(saved('')).toEqual([b, c]);
  });

  it('reads the chosen section first and the ticked ones after it, in the order they had', () => {
    const three = ContentDocument.parse({ ...article, sectionIds: [a, b, c] });
    const saved = (sectionId: string, alsoSectionIds: string[]) => {
      const v = { ...valuesOf(three), alsoSectionsShown: '1', sectionId, alsoSectionIds };
      const out = documentFrom(three, v, '2026-10-23');
      return out.type === 'article' && out.sectionIds;
    };
    expect(valuesOf(three).alsoSectionIds).toEqual([b, c]);
    expect(saved(a, [b, c])).toEqual([a, b, c]);
    expect(saved(a, [d, c, b])).toEqual([a, b, c, d]);
    expect(saved(a, [])).toEqual([a]);
    // The first one ticked as well counts once; the old first stays when it is ticked.
    expect(saved(c, [c, a])).toEqual([c, a]);
    expect(saved('', [c, b])).toEqual([b, c]);
  });

  it('drops an unticked author and adds a new one after the others', () => {
    expect(keepOrder([b, a, c], [d, a, c])).toEqual([a, c, d]);
    expect(keepOrder([b, a], [a, a])).toEqual([a]);
  });

  it("lists the document's own entries first, also those beyond the page", async () => {
    const page = [d, a].map((id) => ({ id, name: `page ${id.at(-1)}` }));
    const found = { [b]: { id: b, name: 'looked up' } } as Record<
      string,
      { id: string; name: string }
    >;
    const list = await withAssigned(
      [b, a, c],
      page,
      async (id) => found[id] ?? null,
      (id) => ({ id, name: id })
    );
    expect(list.map((x) => x.name)).toEqual(['looked up', 'page 1', c, 'page 4']);
  });
});

describe('withoutLocales', () => {
  it('never changes the document it was given', () => {
    const before = structuredClone(article);
    withoutLocales(article, ['nl']);
    expect(article).toEqual(before);
  });
});

describe("a new item's stand-in title (P185-79)", () => {
  const form = (entries: Record<string, string>) => {
    const data = new FormData();
    for (const [k, v] of Object.entries(entries)) data.set(k, v);
    return data;
  };

  it('stays what is stored when the field is left empty', () => {
    const values = valuesFromForm(form({ untitled: 'nl', 'title.nl': '' }));
    expect(values['title.nl']).toBe('(geen titel)');
  });

  it('gives way to a typed title, and does nothing on a form without the marker', () => {
    expect(valuesFromForm(form({ untitled: 'nl', 'title.nl': 'Echt' }))['title.nl']).toBe('Echt');
    expect(valuesFromForm(form({ 'title.nl': '' }))['title.nl']).toBe('');
  });
});

describe('actorLabel (PR #351 review)', () => {
  // Two UUIDv7 ids of the same millisecond: the same time prefix, different random ends.
  const first = '01a1bb4f-8a4d-7000-8000-00000000aaaa';
  const second = '01a1bb4f-8a4d-7000-8000-00000000bbbb';
  const names = { byId: { [first]: 'Sam' }, teamMember: 'Een teamlid' };

  it('names a current member, and anyone else by the team-member words, never an address (ADR 035)', () => {
    expect(actorLabel({ kind: 'operator', operatorId: first }, names)).toBe('Sam');
    expect(actorLabel({ kind: 'operator', operatorId: second }, names)).toBe('Een teamlid');
    // A stored actor of before migration 0053, read without parsing, still shows no address.
    const old = { kind: 'operator', operatorId: second, email: 'oud@example.org' } as const;
    expect(actorLabel(old, names)).toBe('Een teamlid');
  });

  it('tells two keys of the same minute apart', () => {
    const label = (keyId: string) => actorLabel({ kind: 'api-key', keyId }, names);
    expect(label(first)).toBe('API key 0000aaaa');
    expect(label(first)).not.toBe(label(second));
  });

  it('tells two agents of the same minute apart', () => {
    const label = (keyId: string) => actorLabel({ kind: 'agent', sessionId: 's', keyId }, names);
    expect(label(first)).toBe('MCP 0000aaaa');
    expect(label(first)).not.toBe(label(second));
  });
});
