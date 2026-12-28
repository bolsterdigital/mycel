import { describe, expect, it } from 'vitest';
import { pageDocument } from '../testing/fixtures.js';
import { preserveTranslationReview } from './translation-review.js';
import { BLOCK_DEFINITIONS } from './block-types.js';
import { MAX_BLOCKS, assignBlockIds, projectBlock, type Block } from './blocks.js';
import {
  ContentDocument,
  ContentDocumentInput,
  Tags,
  canonicalTag,
  isReservedPageSlug,
  localizedFields,
  readinessIssues,
  slugFromTitle,
} from './model.js';

const heading = (id: string | undefined, text: Record<string, string>) => ({
  ...(id ? { id } : {}),
  type: 'heading' as const,
  version: 1 as const,
  props: { text },
});
const prose = (id: string | undefined, content: Record<string, string>) => ({
  ...(id ? { id } : {}),
  type: 'rich-text' as const,
  version: 1 as const,
  props: {
    content: Object.fromEntries(
      Object.entries(content).map(([l, t]) => [
        l,
        { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] },
      ])
    ),
  },
});
const paywall = (id?: string) => ({
  ...(id ? { id } : {}),
  type: 'paywall' as const,
  version: 1 as const,
  props: {},
});

const page = (over: Record<string, unknown> = {}) =>
  pageDocument({ blocks: [heading('h1', { nl: 'Kop', en: 'Heading' })], ...over });
const article = (over: Record<string, unknown> = {}) => ({
  ...page(),
  type: 'article',
  authorIds: ['01900000-0000-7000-8000-00000000a001'],
  ...over,
});

const messages = (value: unknown) =>
  ContentDocument.safeParse(value).error?.issues.map((i) => i.message) ?? [];

describe('block tree invariants (ADR 020 rules 1 and 4)', () => {
  it('requires unique block ids in the stored document, and lets input omit them', () => {
    expect(
      messages(page({ blocks: [heading('a', { nl: 'x' }), heading('a', { nl: 'y' })] }))
    ).toContain('content.block-id.duplicate');
    expect(messages(page({ blocks: [heading(undefined, { nl: 'x' })] })).length).toBeGreaterThan(0);
    expect(
      ContentDocumentInput.safeParse(page({ blocks: [heading(undefined, { nl: 'x' })] })).success
    ).toBe(true);
  });

  it('keeps given ids and assigns new ones only where missing', () => {
    let n = 0;
    const blocks = assignBlockIds(
      [heading('keep', { nl: 'x' }), heading(undefined, { nl: 'y' })] as never,
      () => `new-${++n}`
    );
    expect(blocks.map((b) => b.id)).toEqual(['keep', 'new-1']);
  });

  it(`allows at most ${MAX_BLOCKS} blocks`, () => {
    const blocks = Array.from({ length: MAX_BLOCKS + 1 }, (_, i) => heading(`b${i}`, { nl: 'x' }));
    expect(messages(page({ blocks }))).toContain('content.blocks.too-many');
    expect(messages(page({ blocks: blocks.slice(1) }))).toEqual([]);
  });

  it('refuses two adjacent rich-text blocks, but not rich text around another block', () => {
    expect(
      messages(page({ blocks: [prose('a', { nl: 'x' }), prose('b', { nl: 'y' })] }))
    ).toContain('content.blocks.adjacent-rich-text');
    expect(
      messages(
        page({
          blocks: [prose('a', { nl: 'x' }), heading('h', { nl: 'k' }), prose('b', { nl: 'y' })],
        })
      )
    ).toEqual([]);
  });

  it('refuses a value for a locale the document does not have', () => {
    expect(messages(page({ title: { nl: 'x', de: 'y' } }))).toContain(
      'i18n.locale-not-in-document'
    );
    expect(messages(page({ defaultLocale: 'de' }))).toContain('i18n.default-not-in-locales');
  });

  it('projects a block to one locale and drops the others', () => {
    const block = prose('a', { nl: 'Nederlands', en: 'ENGLISH DRAFT' }) as unknown as Block;
    expect(JSON.stringify(projectBlock(block, 'nl'))).not.toContain('ENGLISH DRAFT');
  });
});

describe('access and teaser (ADR 016 rule 3, ADR 018 rule 6)', () => {
  const restricted = (teaser: unknown, blocks: unknown[] = [heading('h', { nl: 'x' })]) =>
    article({ blocks, access: { level: 'members', teaser } });

  it('marker needs exactly one top-level paywall block', () => {
    expect(messages(restricted('marker'))).toContain('content.access.marker-needs-one-paywall');
    expect(
      messages(restricted('marker', [heading('h', { nl: 'x' }), paywall('p1'), paywall('p2')]))
    ).toContain('content.access.marker-needs-one-paywall');
    expect(messages(restricted('marker', [heading('h', { nl: 'x' }), paywall('p')]))).toEqual([]);
  });

  it('a paywall block without the marker teaser is refused', () => {
    expect(messages(restricted('lead', [paywall('p')]))).toContain(
      'content.access.paywall-without-marker'
    );
  });

  it('an explicit block count is a non-negative integer within the tree', () => {
    expect(messages(restricted({ blocks: 2 }))).toContain('content.access.teaser-too-long');
    expect(messages(restricted({ blocks: -1 })).length).toBeGreaterThan(0);
    expect(messages(restricted({ blocks: 1.5 })).length).toBeGreaterThan(0);
    expect(messages(restricted({ blocks: 1 }))).toEqual([]);
  });

  it('tier access needs tier ids, and only tier access may have them', () => {
    expect(messages(article({ access: { level: 'tier' } }))).toContain(
      'content.access.tier-ids-required'
    );
    expect(
      messages(
        article({ access: { level: 'members', tierIds: ['01900000-0000-7000-8000-00000000c001'] } })
      )
    ).toContain('content.access.tier-ids-unexpected');
  });

  it('defaults to public with the lead as teaser', () => {
    expect(ContentDocument.parse(page()).access).toEqual({ level: 'public', teaser: 'lead' });
  });
});

describe('readiness per locale (ADR 018 rule 9)', () => {
  const doc = (over: Record<string, unknown>) => ContentDocument.parse(article(over));

  it('needs every visible field in the published locale, with no fallback', () => {
    const d = doc({ blocks: [heading('h', { nl: 'Kop' }), prose('p', { nl: 'Tekst' })] });
    expect(readinessIssues(d, 'nl')).toEqual([]);
    expect(readinessIssues(d, 'en').map((i) => i.path)).toEqual([
      'blocks.0.props.text',
      'blocks.1.props.content',
    ]);
    expect(readinessIssues(d, 'de')).toEqual([
      { path: 'locale', message: 'content.publish.locale-not-in-document' },
    ]);
  });

  it('needs no author, a lead in every locale once given, and the lead for a lead teaser', () => {
    expect(readinessIssues(doc({ authorIds: [] }), 'nl')).toEqual([]);
    expect(readinessIssues(doc({ lead: { nl: 'Intro' } }), 'en').map((i) => i.path)).toContain(
      'lead'
    );
    expect(readinessIssues(doc({ access: { level: 'members' } }), 'nl')).toContainEqual({
      path: 'lead',
      message: 'content.publish.teaser-lead-required',
    });
  });

  it('needs a described hero described in every published locale; a decorative one never (#99)', () => {
    const image = '01900000-0000-7000-8000-0000000099a1';
    expect(readinessIssues(doc({ heroImageId: image }), 'en')).toEqual([]);
    const described = doc({ heroImageId: image, heroAlt: { nl: 'Het plein' } });
    expect(readinessIssues(described, 'nl')).toEqual([]);
    expect(readinessIssues(described, 'en').map((i) => i.path)).toEqual(['heroAlt']);
  });

  it('refuses a hero alt that is empty, blank or without a hero (#99)', () => {
    const image = '01900000-0000-7000-8000-0000000099a1';
    const refused = (fields: Record<string, unknown>) =>
      ContentDocument.safeParse(article(fields)).error?.issues.map((i) => i.message) ?? [];
    expect(refused({ heroImageId: image, heroAlt: {} })).toContain('content.image.alt-required');
    expect(refused({ heroImageId: image, heroAlt: { nl: '  ' } })).toContain(
      'content.image.alt-empty'
    );
    expect(refused({ heroAlt: { nl: 'Het plein' } })).toContain('content.hero.alt-without-image');
    expect(refused({ heroImageId: image, heroAlt: { de: 'Der Platz' } })).toContain(
      'i18n.locale-not-in-document'
    );
  });

  it('treats SEO overrides as optional: absent is derived, present must not be empty', () => {
    expect(
      readinessIssues(doc({ seo: { title: { nl: 'Zoektitel' } } }), 'en').map((i) => i.path)
    ).not.toContain('seo.title');
    expect(messages(article({ seo: { title: { nl: '' } } })).length).toBeGreaterThan(0);
    expect(messages(article({ seo: { canonical: 'https://user:pw@example.org/' } }))).toContain(
      'content.seo.canonical.invalid'
    );
  });
});

describe('the header layout (ADR 025 rule 3)', () => {
  const article = {
    type: 'article',
    defaultLocale: 'nl',
    locales: ['nl'],
    title: { nl: 'Kop' },
    blocks: [],
  };
  const page = { ...article, type: 'page' };

  it('reads an article without one as absent, and takes a closed choice', () => {
    expect(ContentDocument.parse(article)).not.toHaveProperty('presentation');
    expect(ContentDocument.parse({ ...article, presentation: { header: 'cover' } })).toMatchObject({
      presentation: { header: 'cover' },
    });
    expect(
      ContentDocument.safeParse({ ...article, presentation: { header: 'poster' } }).success
    ).toBe(false);
    expect(
      ContentDocument.safeParse({ ...article, presentation: { header: 'cover', zoom: 2 } }).success
    ).toBe(false);
  });

  it('refuses split on an article', () => {
    expect(
      ContentDocument.safeParse({ ...article, presentation: { header: 'split' } }).success
    ).toBe(false);
  });

  it('gives a page cover and split, the button only beside split (amended 2026-11-23)', () => {
    const action = { label: { nl: 'Word actief' }, target: { kind: 'url', url: '/doe-mee' } };
    expect(ContentDocument.safeParse(page).success).toBe(true);
    expect(ContentDocument.safeParse({ ...page, presentation: { header: 'cover' } }).success).toBe(
      true
    );
    expect(
      ContentDocument.parse({ ...page, presentation: { header: 'split', action } })
    ).toMatchObject({ presentation: { header: 'split', action } });
    const cover = ContentDocument.safeParse({ ...page, presentation: { header: 'cover', action } });
    expect(cover.success).toBe(false);
    expect(cover.error?.issues.map((i) => i.message)).toContain('content.header.action-split-only');
    expect(
      ContentDocument.safeParse({
        ...page,
        presentation: { header: 'split', action: { ...action, label: { en: 'Join' } } },
      }).success
    ).toBe(false);
  });

  it('needs the button text in every published locale', () => {
    const doc = ContentDocument.parse({
      ...page,
      locales: ['nl', 'en'],
      title: { nl: 'Kop', en: 'Head' },
      presentation: {
        header: 'split',
        action: { label: { nl: 'Word actief' }, target: { kind: 'url', url: '/doe-mee' } },
      },
    });
    expect(
      localizedFields(doc).find((f) => f.path.join('.') === 'presentation.action.label')
    ).toMatchObject({ required: true });
  });
});

describe('the event profile (ADR 022 rule 3)', () => {
  const event = {
    type: 'page',
    profile: 'event',
    defaultLocale: 'nl',
    locales: ['nl', 'en'],
    title: { nl: 'Buurtavond', en: 'Neighbourhood evening' },
    blocks: [],
  };
  const parse = (doc: object) => ContentDocument.safeParse(doc);
  const messages = (doc: object) => {
    const r = parse(doc);
    return r.success ? [] : r.error.issues.map((i) => i.message);
  };

  it('lets a draft wait for every detail, and publishes only with a start', () => {
    expect(parse(event).success).toBe(true);
    expect(readinessIssues(ContentDocument.parse(event), 'nl')).toContainEqual({
      path: 'event.startsAt',
      message: 'content.publish.event-start-required',
    });
    const dated = ContentDocument.parse({ ...event, event: { startsAt: '2026-12-05T20:00' } });
    expect(readinessIssues(dated, 'nl').map((i) => i.message)).not.toContain(
      'content.publish.event-start-required'
    );
  });

  it('takes wall-clock times and refuses an end before the start or without one', () => {
    expect(messages({ ...event, event: { startsAt: '2026-12-05T20:00:00Z' } })).toContain(
      'content.event.date-invalid'
    );
    expect(messages({ ...event, event: { startsAt: '2026-02-30T20:00' } })).toContain(
      'content.event.date-invalid'
    );
    expect(
      messages({ ...event, event: { startsAt: '2026-12-05T20:00', endsAt: '2026-12-05T19:00' } })
    ).toContain('content.event.ends-before-start');
    expect(messages({ ...event, event: { endsAt: '2026-12-05T22:00' } })).toContain(
      'content.event.end-without-start'
    );
    expect(
      parse({ ...event, event: { startsAt: '2026-12-05T20:00', endsAt: '2026-12-06T02:00' } })
        .success
    ).toBe(true);
  });

  it('needs the place in every published locale once given, and an http(s) online address', () => {
    const placed = ContentDocument.parse({
      ...event,
      event: { startsAt: '2026-12-05T20:00', location: { nl: 'Buurthuis, Kerkstraat 1' } },
    });
    expect(readinessIssues(placed, 'en')).toContainEqual({
      path: 'event.location',
      message: 'content.publish.missing-translation',
    });
    expect(messages({ ...event, event: { onlineUrl: 'ftp://example.org' } })).toContain(
      'content.event.online-url-invalid'
    );
  });

  it('keeps the details to an event page: never on an ordinary page or an article', () => {
    const { profile: _profile, ...page } = event;
    expect(messages({ ...page, event: { startsAt: '2026-12-05T20:00' } })).toContain(
      'content.event.not-an-event'
    );
    expect(parse({ ...event, type: 'article' }).success).toBe(false);
    expect(parse({ ...event, profile: 'meeting' }).success).toBe(false);
  });
});

describe('dossiers (MY-260)', () => {
  const page = {
    type: 'page',
    defaultLocale: 'nl',
    locales: ['nl'],
    title: { nl: 'Huur' },
    blocks: [],
  };
  const parse = (doc: object) => ContentDocument.safeParse(doc);
  const ids = ['a', 'b', 'c', 'd'].map((n) => `00000000-0000-4000-8000-00000000000${n}`);

  it('lets a page or article name up to three dossiers, once each', () => {
    const three = ids.slice(0, 3).map((itemId) => ({ itemId }));
    expect(parse({ ...page, dossiers: three, showDossier: false }).success).toBe(true);
    expect(parse({ ...page, type: 'article', dossiers: three }).success).toBe(true);
    expect(messages({ ...page, dossiers: ids.map((itemId) => ({ itemId })) })).toContain(
      'content.dossier.too-many'
    );
    expect(messages({ ...page, dossiers: [{ itemId: ids[0] }, { itemId: ids[0] }] })).toContain(
      'content.dossier.duplicate'
    );
    expect(parse({ ...page, showDossier: true }).success).toBe(false);
  });

  it('gives a dossier page no dossiers of its own', () => {
    expect(parse({ ...page, profile: 'dossier' }).success).toBe(true);
    expect(messages({ ...page, profile: 'dossier', dossiers: [{ itemId: ids[0] }] })).toContain(
      'content.dossier.on-dossier'
    );
  });
});

describe('the announcement switch (ADR 045 rule 7)', () => {
  it('is false or absent on a page and an article, as the pre-footer switch is', () => {
    const doc = { defaultLocale: 'nl', locales: ['nl'], title: { nl: 'Huur' }, blocks: [] };
    for (const type of ['page', 'article']) {
      const parse = (announcement: unknown) =>
        ContentDocument.safeParse({ ...doc, type, announcement });
      expect(parse(false).data, type).toMatchObject({ announcement: false });
      expect(parse(undefined).success, type).toBe(true);
      expect(parse(true).success, type).toBe(false);
    }
  });
});

describe('routes and tags (brief #8a § 2)', () => {
  it('turns a title into a valid slug, or nothing', () => {
    expect(slugFromTitle('  Wat we doen in 2026 ')).toBe('wat-we-doen-in-2026');
    expect(slugFromTitle('Ærø – Straße')).toBe('aero-strasse');
    expect(slugFromTitle('—')).toBe('');
    const long = slugFromTitle('a'.repeat(62) + ' b');
    expect(long).toBe('a'.repeat(62));
  });

  it.each([
    'admin',
    'api',
    'internal',
    'v1',
    'confirm',
    'reader',
    'articles',
    'authors',
    'sections',
    'tags',
    'assets',
    'healthz',
    'search',
    'nl',
    'en',
    'pt',
    'faq',
  ])('reserves the page slug %s', (slug) => expect(isReservedPageSlug(slug)).toBe(true));

  it.each(['index', 'signup', 'over-ons', 'nl-2026'])('allows the page slug %s', (slug) =>
    expect(isReservedPageSlug(slug)).toBe(false)
  );

  it('canonicalises tags to NFC, trimmed, lowercase, single-spaced, deduplicated in order', () => {
    expect(canonicalTag('  Café   Politiek ')).toBe('café politiek');
    expect(Tags.parse(['Klimaat', 'klimaat ', 'Den Haag', 'co2-uitstoot'])).toEqual([
      'klimaat',
      'den haag',
      'co2-uitstoot',
    ]);
    expect(Tags.safeParse(['#hashtag']).success).toBe(false);
    expect(Tags.safeParse(Array.from({ length: 21 }, (_, i) => `t${i}`)).success).toBe(false);
  });
});

describe('locale-wide translation review', () => {
  it.each([undefined, {}, { en: [] }])(
    'preserves ordinary documents without pending review (%j)',
    (markers) => {
      const previous = ContentDocument.parse(
        page({ ...(markers ? { machineTranslation: markers } : {}) })
      );
      const next = ContentDocument.parse({
        ...previous,
        title: { nl: 'Gewijzigd', en: 'Changed' },
      });
      // Empty client metadata is not a review requirement; no new metadata is invented.
      const saved = preserveTranslationReview(previous, next);
      expect(saved.machineTranslation).toBeUndefined();
      expect({ ...saved, machineTranslation: next.machineTranslation }).toEqual(next);
    }
  );

  it.each(['locales', 'blocks.deleted.props.content'])(
    'blocks reserved and legacy markers immediately, even without that field (%s)',
    (path) => {
      const previous = ContentDocument.parse(page({ machineTranslation: { en: [path] } }));
      expect(readinessIssues(previous, 'en')).toContainEqual({
        path,
        message: 'content.publish.machine-translation-unreviewed',
      });
      const next = preserveTranslationReview(
        previous,
        ContentDocument.parse({ ...previous, machineTranslation: {} })
      );
      expect(next.machineTranslation).toEqual({ en: ['locales'] });
      expect(previous.machineTranslation).toEqual({ en: [path] });
    }
  );

  it.each([
    ['canonical', { seo: { canonical: 'https://example.org/translated' } }],
    ['tags', { tags: ['translated text'] }],
    [
      'list slug',
      { delivery: { email: { listId: 'translated-text', subject: { nl: 'Onderwerp' } } } },
    ],
    [
      'credit',
      {
        blocks: [
          {
            id: 'photo',
            type: 'image',
            version: 1,
            props: {
              ...BLOCK_DEFINITIONS.image.examples[0]!.props,
              credit: { work: { title: 'Translated text', maker: 'Maker' }, photographer: null },
            },
          },
        ],
      },
    ],
    [
      'quote name and URL',
      {
        blocks: [
          {
            id: 'quote',
            type: 'quote',
            version: 1,
            props: {
              text: { en: 'Text' },
              attribution: { name: 'Translated text', url: 'https://example.org/text' },
            },
          },
        ],
      },
    ],
    [
      'action URL',
      {
        blocks: [
          {
            id: 'cta',
            type: 'cta',
            version: BLOCK_DEFINITIONS.cta.version,
            props: {
              title: { en: 'Text' },
              actions: [
                { label: { en: 'Text' }, target: { kind: 'url', url: '/translated-text' } },
              ],
            },
          },
        ],
      },
    ],
    [
      'video id',
      {
        blocks: [
          {
            id: 'video',
            type: 'video-embed',
            version: 1,
            props: { provider: 'vimeo', videoId: '123456', title: { en: 'Text' } },
          },
        ],
      },
    ],
  ])('refuses nonprojected text in %s while review is pending', (_name, change) => {
    const previous = ContentDocument.parse(article({ machineTranslation: { en: ['locales'] } }));
    const next = ContentDocument.parse({ ...previous, ...change });
    expect(() => preserveTranslationReview(previous, next)).toThrowError(
      expect.objectContaining({ code: 'invalid_input' })
    );
  });

  it('allows known non-text controls while retaining review', () => {
    const previous = ContentDocument.parse(
      page({
        machineTranslation: { en: ['locales'] },
        blocks: [
          {
            id: 'image',
            type: 'image',
            version: 1,
            props: BLOCK_DEFINITIONS.image.examples[0]!.props,
          },
        ],
      })
    );
    const next = ContentDocument.parse({
      ...previous,
      seo: { noindex: true },
      blocks: [{ ...previous.blocks[0]!, props: { ...previous.blocks[0]!.props, layout: 'wide' } }],
    });
    const saved = preserveTranslationReview(previous, next);
    expect(saved.machineTranslation).toEqual({ en: ['locales'] });
    expect(saved.blocks).toEqual(next.blocks);
  });
});

describe('vacancy metadata', () => {
  const page = { ...pageDocument(), profile: 'vacancy' };
  it('can publish without vacancy fields', () => {
    expect(readinessIssues(ContentDocument.parse(page), 'nl')).toEqual([]);
  });
  it.each([
    { closesOn: '2027-02-29' },
    { hours: { min: 36, max: 24 } },
    { hours: { min: 0 } },
    { salary: { min: -1, period: 'month' } },
    { apply: { url: 'http://example.org' } },
    { apply: { url: 'https://example.org', email: 'hr@example.org' } },
  ])('refuses invalid details %j', (vacancy) => {
    expect(ContentDocument.safeParse({ ...page, vacancy }).success).toBe(false);
  });
  it('restricts metadata to vacancy pages', () => {
    expect(
      ContentDocument.safeParse({ ...page, profile: 'event', vacancy: { contract: 'permanent' } })
        .success
    ).toBe(false);
  });
});
