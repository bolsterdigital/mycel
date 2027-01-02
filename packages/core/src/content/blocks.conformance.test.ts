// Block conformance in core (TODO #8b2, testing.md): driven by the registry, so a new type is
// covered by adding its entry. Every example validates, every enumerated value has an example,
// both projections carry only their own locale (a sentinel in the other proves no field leaks),
// readiness asks for every visible field, refusals are typed, and references come out per block.
// Rendering, HTML/Markdown and axe are the renderer's suite (#8c), which imports these examples.

import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  BLOCK_DEFINITIONS,
  BLOCK_TYPES,
  Block,
  BlockInput,
  EXAMPLE_IDS,
  MAX_BLOCKS,
  blockLocalized,
  blockReferences,
  blockReferenceRows,
  blockTreeIssues,
  projectBlock,
  upgradeBlockVersions,
  type BlockField,
  type BlockType,
} from './blocks.js';
import { DEFAULT_ENTITLEMENTS } from '../entitlements/model.js';
import { Invoker } from '../invoke.js';
import { systemPrincipal } from '../principal.js';
import {
  LOCALE_SENTINEL,
  markEnglish,
  MemoryUnitOfWork,
  probeForm,
  TENANT,
} from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { imageUsesIn } from '../media/listing.js';
import { altWarnings } from './model.js';
import { ContentDocument, ContentDocumentInput, readinessIssues } from './model.js';

const examples = BLOCK_TYPES.flatMap((type) =>
  BLOCK_DEFINITIONS[type].examples.map((e, i) => ({
    type,
    name: e.name,
    input: {
      id: `${type}-${i}`,
      type,
      version: BLOCK_DEFINITIONS[type].version,
      props: e.props,
    } as unknown,
  }))
);
const stored = (input: unknown) => Block.parse(input);

/** The example's document in nl and en, so readiness and projection run on real documents. */
const docOf = (blocks: unknown[]) =>
  ContentDocument.parse({
    type: 'page',
    defaultLocale: 'nl',
    locales: ['nl', 'en'],
    title: { nl: 'Titel', en: 'Title' },
    blocks,
    // A paywall is only valid as the marker teaser of a restricted page.
    ...(blocks.some((b) => (b as { type: string }).type === 'paywall')
      ? { access: { level: 'members', teaser: 'marker' } }
      : {}),
  });

/** Every localised map of a value: objects whose keys are all locales of the examples. */
function localeKeysOf(value: unknown, out: string[][] = []): string[][] {
  if (Array.isArray(value)) value.forEach((v) => localeKeysOf(v, out));
  else if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    if (keys.length && keys.every((k) => k === 'nl' || k === 'en')) out.push(keys);
    Object.values(value).forEach((v) => localeKeysOf(v, out));
  }
  return out;
}

describe('block registry', () => {
  it('lists every type once and gives each its current version and examples', () => {
    const versioned: Partial<Record<BlockType, number>> = {
      faq: 2,
      cta: 4,
      gallery: 2,
      'people-grid': 2,
    };
    expect(new Set(BLOCK_TYPES).size).toBe(BLOCK_TYPES.length);
    for (const type of BLOCK_TYPES) {
      expect(BLOCK_DEFINITIONS[type].version).toBe(versioned[type] ?? 1);
      expect(BLOCK_DEFINITIONS[type].examples.length).toBeGreaterThan(0);
    }
  });

  it.each(examples)('$name validates as input and as a stored block', ({ input }) => {
    expect(BlockInput.safeParse(input).success).toBe(true);
    expect(Block.safeParse(input).success).toBe(true);
  });

  it.each(BLOCK_TYPES)('%s has an example for every enumerated value', (type) => {
    const def = BLOCK_DEFINITIONS[type];
    const parsed = examples.filter((e) => e.type === type).map((e) => stored(e.input));
    for (const [field, values] of Object.entries(def.variants))
      for (const value of values)
        expect(
          parsed.some((b) => (b.props as Record<string, unknown>)[field] === value),
          `${type}.${field} = ${value}`
        ).toBe(true);
  });

  it.each(examples)('$name is complete in nl and en: both locales are ready', ({ input }) => {
    const doc = docOf([input]);
    expect(readinessIssues(doc, 'nl')).toEqual([]);
    expect(readinessIssues(doc, 'en')).toEqual([]);
  });

  it('exports JSON Schema for every type through the Zod conversion', async () => {
    const { toJsonSchema } = await import('../json-schema.js');
    const schema = JSON.stringify(toJsonSchema(BlockInput as unknown as z.ZodTypeAny, 'input'));
    for (const type of BLOCK_TYPES) expect(schema).toContain(`"${type}"`);
  });
});

describe('FAQ v1 read conversion', () => {
  const old = () => ({
    id: 'faq-legacy',
    type: 'faq',
    version: 1,
    props: structuredClone(BLOCK_DEFINITIONS.faq.examples[0]!.props),
  });

  it('upgrades only the FAQ in memory and keeps identity, locales and item links', () => {
    const raw = docOf([]);
    const before = { ...raw, blocks: [old()] };
    const bytes = JSON.stringify(before);
    const upgraded = upgradeBlockVersions(before);
    const parsed = ContentDocument.parse(upgraded);
    expect(JSON.stringify(before)).toBe(bytes);
    expect(parsed.blocks[0]).toMatchObject({
      id: 'faq-legacy',
      type: 'faq',
      version: 2,
      props: { width: 'content' },
    });
    expect((parsed.blocks[0]?.props as { entries?: unknown } | undefined)?.entries).toEqual(
      old().props.entries
    );
    expect(blockReferenceRows(parsed.blocks)).toEqual([
      { blockId: 'faq-legacy', type: 'item', refId: EXAMPLE_IDS.item },
    ]);
    expect(upgradeBlockVersions(upgraded)).toEqual(upgraded);
  });

  it('refuses malformed old props, extra keys and future versions', () => {
    const raw = docOf([]);
    for (const props of [
      { ...old().props, width: 'wide' },
      { ...old().props, unknown: 'x' },
      { ...old().props, entries: [] },
    ])
      expect(() => upgradeBlockVersions({ ...raw, blocks: [{ ...old(), props }] })).toThrow();
    expect(() =>
      ContentDocument.parse(upgradeBlockVersions({ ...raw, blocks: [{ ...old(), version: 3 }] }))
    ).toThrow();
  });
});

describe('gallery v1 read conversion', () => {
  const { variant: _, ...props } = structuredClone(
    BLOCK_DEFINITIONS.gallery.examples.find((e) => e.name === 'gallery-carousel-content')!.props
  );
  const old = (extra: object) => ({
    id: 'gallery-legacy',
    name: { nl: 'De tocht' },
    type: 'gallery',
    version: 1,
    props: { ...props, ...extra },
  });

  it.each([
    ['row', { variant: 'row' }, 'carousel'],
    ['grid', { variant: 'grid' }, 'grid'],
    ['no variant', {}, 'grid'],
  ])('reads %s and keeps the images, the width and the name', (_name, extra, variant) => {
    const before = { ...docOf([]), blocks: [old(extra)] };
    const bytes = JSON.stringify(before);
    const upgraded = upgradeBlockVersions(before);
    const [block] = ContentDocument.parse(upgraded).blocks;
    expect(block).toMatchObject({
      id: 'gallery-legacy',
      name: { nl: 'De tocht' },
      version: 2,
      props: { variant, width: 'content', images: props.images },
    });
    expect(upgradeBlockVersions(upgraded)).toEqual(upgraded);
    expect(JSON.stringify(before)).toBe(bytes);
  });

  it('refuses the new name in the old version and the old name in the new one', () => {
    expect(() => upgradeBlockVersions({ blocks: [old({ variant: 'carousel' })] })).toThrow();
    const row = { ...old({ variant: 'row' }), version: 2 };
    expect(ContentDocument.safeParse({ ...docOf([]), blocks: [row] }).success).toBe(false);
  });
});

describe('people-grid v1 read conversion', () => {
  const person = EXAMPLE_IDS.item;
  const old = (props: object = {}) => ({
    id: 'people-legacy',
    name: { nl: 'De redactie' },
    type: 'people-grid',
    version: 1,
    props: { source: 'selection', people: [{ personId: person }], ...props },
  });

  it.each([
    ['a stored choice', { columns: '4', showBio: false, showRole: false }, false, false],
    ['the old defaults', {}, true, true],
  ])('drops the columns of %s and keeps what it shows', (_name, props, showBio, showRole) => {
    const before = { ...docOf([]), blocks: [old(props)] };
    const bytes = JSON.stringify(before);
    const upgraded = upgradeBlockVersions(before);
    const [block] = ContentDocument.parse(upgraded).blocks;
    expect(block).toMatchObject({
      id: 'people-legacy',
      name: { nl: 'De redactie' },
      version: 2,
      props: { people: [{ personId: person }], showBio, showRole, showContact: false },
    });
    expect(block?.props).not.toHaveProperty('columns');
    expect(blockReferenceRows([block!])).toEqual([
      { blockId: 'people-legacy', type: 'person', refId: person },
    ]);
    expect(upgradeBlockVersions(upgraded)).toEqual(upgraded);
    expect(JSON.stringify(before)).toBe(bytes);
  });

  it('refuses a column count nobody could store and one in the new version', () => {
    expect(() => upgradeBlockVersions({ blocks: [old({ columns: '5' })] })).toThrow();
    const late = { ...old({ columns: '3' }), version: 2 };
    expect(ContentDocument.safeParse({ ...docOf([]), blocks: [late] }).success).toBe(false);
  });
});

describe('CTA read conversion', () => {
  const v1 = {
    name: { nl: 'Actie' },
    type: 'cta',
    version: 1,
    props: { ...BLOCK_DEFINITIONS.cta.examples[1]!.props, width: 'wide' },
  };
  const v2 = {
    ...v1,
    version: 2,
    props: { ...v1.props, variant: 'highlight', width: 'intermediate' },
  };

  const v3 = { ...v2, version: 3 };

  it.each([
    [1, v1],
    [2, v2],
    [3, v3],
  ])(
    'keeps v%i variant, actions and name in a pattern and an immutable revision, and reads the lost width as wide',
    (_, old) => {
      const doc = { ...docOf([]), blocks: [{ ...old, id: 'cta-legacy' }] };
      const before = JSON.stringify(doc);
      const upgraded = upgradeBlockVersions(doc);
      const current = { ...old, version: 4, props: { ...old.props, width: 'wide' } };
      const block = { ...current, id: 'cta-legacy' };
      expect(ContentDocument.parse(upgraded).blocks).toEqual([block]);
      expect(block.props.actions).toHaveLength(2);
      expect(upgradeBlockVersions(upgraded)).toEqual(upgraded);
      expect(JSON.stringify(doc)).toBe(before);
      expect(upgradeBlockVersions({ blocks: [old] })).toEqual({
        blocks: [current],
      });
    }
  );

  it('refuses the lost width in the current version', () => {
    const current = { ...v3, id: 'cta', version: 4 };
    expect(ContentDocument.safeParse({ ...docOf([]), blocks: [current] }).success).toBe(false);
  });

  it('refuses a version 1 payload with a version 2 width or variant', () => {
    for (const patch of [{ width: 'intermediate' }, { variant: 'highlight' }]) {
      expect(() =>
        upgradeBlockVersions({ blocks: [{ ...v1, props: { ...v1.props, ...patch } }] })
      ).toThrow();
    }
  });

  it('refuses a reading option before v3 and accepts only the current version for new writes', () => {
    const revision = docOf([]);
    const props = BLOCK_DEFINITIONS.cta.examples.find(
      (e) => e.name === 'cta-continue-reading'
    )!.props;
    for (const old of [v1, v2]) {
      const legacy = {
        ...old,
        props: { ...old.props, actions: props.actions, continueReading: true },
      };
      expect(() => upgradeBlockVersions({ blocks: [legacy] })).toThrow();
      expect(ContentDocumentInput.safeParse({ ...revision, blocks: [old] }).success).toBe(false);
    }
    const current = { type: 'cta', version: 4, props };
    expect(ContentDocumentInput.parse({ ...revision, blocks: [current] }).blocks).toMatchObject([
      current,
    ]);
  });
});

it('keeps the existing two-action CTA and requires one configured action when readers can continue', () => {
  const legacy = BLOCK_DEFINITIONS.cta.props.parse(BLOCK_DEFINITIONS.cta.examples[1]!.props);
  expect(legacy).not.toHaveProperty('continueReading');
  expect(legacy.actions).toHaveLength(2);
  const dismissible = BLOCK_DEFINITIONS.cta.props.safeParse({ ...legacy, continueReading: true });
  expect(dismissible.error?.issues).toMatchObject([
    { path: ['actions'], message: 'content.cta.one-action-to-continue' },
  ]);
});

/** The object shape under defaults, optionals, nullables and refinements, or null for a leaf. */
function shapeOf(schema: z.ZodTypeAny): Record<string, z.ZodTypeAny> | null {
  if (schema instanceof z.ZodObject) return schema.shape as Record<string, z.ZodTypeAny>;
  if (
    schema instanceof z.ZodOptional ||
    schema instanceof z.ZodNullable ||
    schema instanceof z.ZodDefault
  )
    return shapeOf(schema._def.innerType as z.ZodTypeAny);
  if (schema instanceof z.ZodArray) return shapeOf(schema.element as z.ZodTypeAny);
  return null;
}

/** Keys of the shape without a field description, and descriptions without a key, as paths. */
function undescribed(schema: z.ZodTypeAny, fields: readonly BlockField[], at: string): string[] {
  const shape = shapeOf(schema) ?? {};
  const keys = Object.keys(shape);
  const described = fields.map((f) => f.key);
  return [
    ...keys.filter((k) => !described.includes(k)).map((k) => `${at}.${k} has no description`),
    ...described.filter((k) => !keys.includes(k)).map((k) => `${at}.${k} is not in the schema`),
    ...fields.flatMap((f) =>
      (f.kind === 'group' || f.kind === 'list') && shape[f.key]
        ? undescribed(shape[f.key]!, f.fields, `${at}.${f.key}`)
        : []
    ),
  ];
}

describe('field descriptions (brief content-editor § B)', () => {
  it('describes every prop of every type, nested ones included, and nothing else', () => {
    expect(
      BLOCK_TYPES.flatMap((type) =>
        undescribed(BLOCK_DEFINITIONS[type].props, BLOCK_DEFINITIONS[type].fields, type)
      )
    ).toEqual([]);
  });

  it('offers exactly the enumerated values of every choice', () => {
    for (const type of BLOCK_TYPES) {
      const d = BLOCK_DEFINITIONS[type];
      for (const f of d.fields)
        if (f.kind === 'choice' && f.key in d.variants)
          expect(f.options, `${type}.${f.key}`).toEqual(
            (d.variants as Record<string, readonly string[]>)[f.key]
          );
    }
  });

  it('starts a new form on the defaults of the schema', () => {
    const differ = BLOCK_TYPES.flatMap((type) => {
      const shape = shapeOf(BLOCK_DEFINITIONS[type].props)!;
      return BLOCK_DEFINITIONS[type].fields.flatMap((f) => {
        if (f.kind !== 'choice' && f.kind !== 'boolean') return [];
        const unset = shape[f.key]!.safeParse(undefined);
        const shown = f.kind === 'choice' ? (f.initial ?? f.options[0]) : (f.initial ?? false);
        // A prop without a default is the editor's to choose, and an omitted one reads as unset.
        return !unset.success || unset.data === undefined || unset.data === shown
          ? []
          : [`${type}.${f.key} shows ${shown}, stores ${String(unset.data)}`];
      });
    });
    expect(differ).toEqual([]);
  });
});

describe('locale projection', () => {
  it.each(examples)('$name projected to nl carries nothing of en', ({ input }) => {
    const block = stored(markEnglish(input));
    // Not vacuous: a block with localised fields really carries the sentinel before projection.
    if (blockLocalized(block).length) expect(JSON.stringify(block)).toContain(LOCALE_SENTINEL);
    const projected = projectBlock(block, 'nl');
    expect(JSON.stringify(projected)).not.toContain(LOCALE_SENTINEL);
    for (const keys of localeKeysOf(projected.props)) expect(keys).toEqual(['nl']);
  });

  it.each(examples)('$name projected to en keeps every en value and only those', ({ input }) => {
    const block = stored(input);
    const projected = projectBlock(block, 'en');
    for (const keys of localeKeysOf(projected.props)) expect(keys).toEqual(['en']);
    for (const f of blockLocalized(projected)) expect(Object.keys(f.value)).toEqual(['en']);
    // Projection only reduces maps: non-localised props are the same values.
    expect(projected.id).toBe(block.id);
    expect(projected.type).toBe(block.type);
  });

  it('describes nested fields: hero image and actions, faq answers, quote attribution', () => {
    const paths = (type: BlockType, name: string) => {
      const e = examples.find((x) => x.type === type && x.name === name)!;
      return blockLocalized(stored(e.input)).map((f) => f.path.join('.'));
    };
    expect(paths('hero', 'hero-cover')).toEqual([
      'props.title',
      'props.body',
      'props.image.alt',
      'props.image.caption',
      'props.actions.0.label',
      'props.actions.1.label',
    ]);
    expect(paths('faq', 'faq-list')).toContain('props.entries.1.answer');
    expect(paths('quote', 'quote-blockquote')).toEqual(['props.text', 'props.attribution.role']);
  });
});

describe('social conversation permalinks', () => {
  const example = { id: 'conversation', type: 'social-conversation', version: 1 };

  it('allows publication in a locale with no posts', () => {
    const draft = {
      ...example,
      props: { blueskyPost: { nl: 'https://bsky.app/profile/did:plc:example/post/3k4duaz5vfs2b' } },
    };
    const doc = docOf([draft]);
    expect(readinessIssues(doc, 'nl')).toEqual([]);
    expect(readinessIssues(doc, 'en')).toEqual([]);
    const projected = projectBlock(doc.blocks[0]!, 'en');
    expect(stored(projected).props).toEqual({ blueskyPost: {} });
  });

  it.each([
    ['blueskyPost', 'http://bsky.app/profile/example.org/post/3k4duaz5vfs2b'],
    ['blueskyPost', 'https://bsky.app.evil.example/profile/example.org/post/3k4duaz5vfs2b'],
    ['blueskyPost', 'https://bsky.app/profile/example.org'],
    ['mastodonPost', 'https://user@social.example.org/@otterdam/123'],
    ['mastodonPost', 'https://social.example.org/@otterdam'],
    ['mastodonPost', 'https://127.0.0.1/@otterdam/123'],
    ['mastodonPost', 'https://social.example.org/@otterdam/123?bad=>'],
    ['mastodonPost', 'javascript:alert(1)'],
  ])('rejects %s with %s', (key, href) => {
    const result = BlockInput.safeParse({ ...example, props: { [key]: { nl: href } } });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]).toMatchObject({
      path: ['props', key, 'nl'],
      message: 'content.social-conversation.post-url',
    });
  });
});

describe('readiness of nested and optional fields', () => {
  const hero = examples.find((e) => e.name === 'hero-cover')!.input as {
    props: Record<string, unknown>;
  };
  const without = (path: (string | number)[]) => {
    const copy = structuredClone(hero) as Record<string, unknown>;
    let at = copy as Record<string | number, unknown>;
    for (const k of path) at = at[k] as Record<string | number, unknown>;
    delete at['en'];
    return copy;
  };

  it.each([
    [['props', 'title'], 'blocks.0.props.title'],
    [['props', 'body'], 'blocks.0.props.body'],
    [['props', 'image', 'alt'], 'blocks.0.props.image.alt'],
    [['props', 'image', 'caption'], 'blocks.0.props.image.caption'],
    [['props', 'actions', 1, 'label'], 'blocks.0.props.actions.1.label'],
  ])('a draft may miss en at %j, publishing en may not', (path, issue) => {
    const doc = docOf([without(path)]);
    expect(readinessIssues(doc, 'nl')).toEqual([]);
    expect(readinessIssues(doc, 'en')).toEqual([
      { path: issue, message: 'content.publish.missing-translation' },
    ]);
  });

  it('a blank rich-text document is no translation: publishing that locale may not (#130)', () => {
    const blank = { type: 'doc', content: [{ type: 'paragraph' }] };
    const words = {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Tekst' }] }],
    };
    const doc = docOf([
      { id: 'b', type: 'rich-text', version: 1, props: { content: { nl: words, en: blank } } },
    ]);
    expect(readinessIssues(doc, 'nl')).toEqual([]);
    expect(readinessIssues(doc, 'en')).toEqual([
      { path: 'blocks.0.props.content', message: 'content.publish.missing-translation' },
    ]);
  });

  it('a decorative image asks for no alt text in any locale', () => {
    const e = examples.find((x) => x.name === 'image-full-decorative')!;
    const doc = docOf([e.input]);
    expect(readinessIssues(doc, 'en')).toEqual([]);
    expect(blockLocalized(doc.blocks[0]!)).toEqual([]);
  });
});

describe('refusals', () => {
  const base = (type: BlockType, name?: string) => {
    const e = examples.find((x) => x.type === type && (!name || x.name === name))!;
    return structuredClone(e.input) as { id: string; type: string; version: number; props: any };
  };
  const refused = (block: unknown) => expect(BlockInput.safeParse(block).success).toBe(false);
  const issue = (block: unknown) => {
    const r = BlockInput.safeParse(block);
    return r.success ? [] : r.error.issues.map((i) => i.message);
  };

  it('refuses an unknown type, a future version and an unknown prop on every type', () => {
    refused({ type: 'gallery', version: 2, props: {} });
    for (const type of BLOCK_TYPES) {
      refused({ ...base(type), version: BLOCK_DEFINITIONS[type].version + 1 });
      refused({ ...base(type), props: { ...base(type).props, className: 'x' } });
    }
  });

  it('refuses an unknown variant, width, align or layout', () => {
    refused({ ...base('hero'), props: { ...base('hero').props, variant: 'fullscreen' } });
    refused({ ...base('cta'), props: { ...base('cta').props, width: 'narrow' } });
    refused({ ...base('cta'), props: { ...base('cta').props, align: 'justify' } });
    refused({ ...base('image'), props: { ...base('image').props, layout: 'float' } });
    // A hero's image is content width only; floats belong to the image block.
    const hero = base('hero', 'hero-cover');
    refused({ ...hero, props: { ...hero.props, image: { ...hero.props.image, layout: 'wide' } } });
    // The #8a types gain no variant.
    refused({ ...base('heading'), props: { ...base('heading').props, variant: 'big' } });
  });

  it('refuses unsafe link targets in actions and quote sources', () => {
    const cta = base('cta');
    for (const url of [
      'javascript:alert(1)',
      'data:text/html,x',
      '//evil.example',
      'https://user:pw@example.org',
      'https://example.org/\u0000',
    ])
      refused({
        ...cta,
        props: { ...cta.props, actions: [{ label: { nl: 'x' }, target: { kind: 'url', url } }] },
      });
    refused({
      ...cta,
      props: {
        ...cta.props,
        actions: [{ label: { nl: 'x' }, target: { kind: 'item', itemId: 'about' } }],
      },
    });
    const quote = base('quote');
    for (const url of ['mailto:a@example.org', '/intern', 'ftp://example.org'])
      refused({ ...quote, props: { ...quote.props, attribution: { name: 'A', url } } });
  });

  it('keeps alt and decorative consistent', () => {
    const img = base('image');
    expect(issue({ ...img, props: { ...img.props, decorative: true } })).toContain(
      'content.image.decorative-alt'
    );
    // Not decorative without alt is "alt missing" (ADR 020 rule 3, 2026-11-22): valid, and a
    // warning that names the use, nested ones included, until someone describes it.
    const missing = { ...img, props: { ...img.props, alt: null } };
    expect(BlockInput.safeParse(missing).success).toBe(true);
    expect(altWarnings({ blocks: [img as never] })).toEqual([]);
    expect(altWarnings({ blocks: [img as never, missing as never] })).toEqual([
      { path: 'blocks.1.props.alt', blockId: img.id, message: 'content.publish.alt-missing' },
    ]);
    const gallery = base('gallery');
    const shots = gallery.props.images as Record<string, unknown>[];
    const lacking = {
      ...gallery,
      props: { ...gallery.props, images: [shots[0], { ...shots[1], alt: null }] },
    };
    expect(BlockInput.safeParse(lacking).success).toBe(true);
    expect(altWarnings({ blocks: [lacking as never] }).map((w) => w.path)).toEqual([
      'blocks.0.props.images.1.alt',
    ]);
    refused({ ...img, props: { ...img.props, alt: { nl: '' } } });
    expect(issue({ ...img, props: { ...img.props, alt: { nl: '   ' } } })).toContain(
      'content.image.alt-empty'
    );
  });

  it('asks a cover or split hero for its image, and bounds actions and entries', () => {
    const hero = base('hero', 'hero-cover');
    const { image: _image, ...noImage } = hero.props;
    expect(issue({ ...hero, props: noImage })).toContain('content.hero.image-required');
    refused({
      ...hero,
      props: { ...hero.props, actions: [1, 2, 3].map(() => hero.props.actions[0]) },
    });
    const cta = base('cta');
    refused({ ...cta, props: { ...cta.props, actions: [] } });
    const faq = base('faq');
    refused({ ...faq, props: { ...faq.props, entries: [] } });
    refused({ ...faq, props: { ...faq.props, entries: Array(31).fill(faq.props.entries[0]) } });
    const cards = base('cards');
    const one = cards.props.cards[0];
    refused({ ...cards, props: { ...cards.props, cards: [one] } });
    refused({ ...cards, props: { ...cards.props, cards: Array(7).fill(one) } });
    const gallery = base('gallery');
    const shot = gallery.props.images[0];
    refused({ ...gallery, props: { ...gallery.props, images: [shot] } });
    refused({ ...gallery, props: { ...gallery.props, images: Array(25).fill(shot) } });
    refused({ ...gallery, props: { ...gallery.props, images: [shot, { ...shot, mediaId: '' }] } });
    refused({
      ...gallery,
      props: { ...gallery.props, images: [shot, { ...shot, decorative: true }] },
    });
    const audio = base('audio');
    refused({ ...audio, props: { ...audio.props, fileId: '' } });
    refused({ ...audio, props: { title: audio.props.title } });
    refused({ ...audio, props: { ...audio.props, title: {} } });
    const timeline = base('timeline');
    const moment = timeline.props.events[0];
    refused({ ...timeline, props: { ...timeline.props, events: [moment] } });
    refused({ ...timeline, props: { ...timeline.props, events: Array(25).fill(moment) } });
    for (const date of ['', '2026-02-30', '2 maart 2026', '2026-03'])
      refused({ ...timeline, props: { ...timeline.props, events: [moment, { ...moment, date }] } });
    const files = base('file-download');
    const file = files.props.files[0];
    refused({ ...files, props: { ...files.props, files: [] } });
    refused({ ...files, props: { ...files.props, files: Array(13).fill(file) } });
    refused({ ...files, props: { ...files.props, files: [{ ...file, fileId: '' }] } });
    refused({ ...files, props: { ...files.props, files: [{ fileId: file.fileId }] } });
    refused({
      ...cards,
      props: {
        ...cards.props,
        cards: [{ ...one, actions: [one.actions[0], one.actions[0]] }, one],
      },
    });
  });

  it('bounds player and watch ids and validates credit links separately', () => {
    const video = base('video-embed');
    const withId = (provider: string, videoId: string) => ({
      ...video,
      props: { ...video.props, provider, videoId },
    });
    expect(BlockInput.safeParse(withId('youtube', 'dQw4w9WgXcQ')).success).toBe(true);
    expect(BlockInput.safeParse(withId('vimeo', '76979871')).success).toBe(true);
    const bunnyId = '12345/12345678-abcd-4321-9876-0123456789ab';
    expect(BlockInput.safeParse(withId('bunny-stream', bunnyId)).success).toBe(true);
    for (const [p, id] of [
      ['bunny-stream', `https://player.mediadelivery.net/embed/${bunnyId}`],
      ['bunny-stream', `${bunnyId}?autoplay=true`],
      ['bunny-stream', '12345/../anything'],
      ['youtube', 'dQw4w9WgXc'],
      ['youtube', 'dQw4w9WgXc"'],
      ['vimeo', 'abc'],
      ['vimeo', '123456789012345678901'],
      ['youtube', 'https://youtu.be/dQw4w9WgXcQ'],
    ])
      refused(withId(p!, id!));
    refused({ ...video, props: { ...video.props, html: '<iframe>' } });
    refused({ ...video, props: { ...video.props, autoplay: true } });
    for (const invalid of [
      { youtubeWatchId: 'https://youtu.be/dQw4w9WgXcQ' },
      { durationSeconds: '0' },
      { makerUrl: 'javascript:void(0)' },
      { licenceUrl: '//example.org/licence' },
    ])
      refused({ ...video, props: { ...video.props, ...invalid } });
  });

  it('keeps text bounds: labels 100, short text 200, body 5000', () => {
    const cta = base('cta');
    refused({
      ...cta,
      props: {
        ...cta.props,
        actions: [{ ...cta.props.actions[0], label: { nl: 'x'.repeat(101) } }],
      },
    });
    refused({ ...cta, props: { ...cta.props, title: { nl: 'x'.repeat(201) } } });
    refused({ ...cta, props: { ...cta.props, body: { nl: 'x'.repeat(5001) } } });
  });
});

describe('tree invariants with the new types', () => {
  it('counts every type against the 200-block limit and keeps ids unique', () => {
    const img = (i: number) => ({
      ...(examples.find((e) => e.type === 'image')!.input as { type: string }),
      id: `i${i}`,
    });
    expect(blockTreeIssues(Array.from({ length: MAX_BLOCKS }, (_, i) => img(i)))).toEqual([]);
    expect(
      blockTreeIssues(Array.from({ length: MAX_BLOCKS + 1 }, (_, i) => img(i)))
    ).toContainEqual({
      path: [],
      message: 'content.blocks.too-many',
    });
    expect(blockTreeIssues([img(1), img(1)])).toContainEqual({
      path: [1, 'id'],
      message: 'content.block-id.duplicate',
    });
  });
});

describe('image uses', () => {
  // `mediaMissingAlt` and its SQL twin recognise an image by this shape, on any block type.
  it('names every image slot of every example in the one shape of an image use', () => {
    for (const { type, input } of examples) {
      const block = stored(input);
      const inSlots = blockReferences([block]).media;
      const found = imageUsesIn(block.props).map((use) => use.mediaId);
      expect(new Set(found), `${type}`).toEqual(new Set(inSlots));
    }
  });
});

describe('references', () => {
  const rows = (name: string) => {
    const e = examples.find((x) => x.name === name)!;
    return blockReferenceRows([stored(e.input)]).map((r) => `${r.blockId} ${r.type} ${r.refId}`);
  };

  it('extracts media, forms and item links per block, once per target', () => {
    expect(rows('image-content')).toEqual([`image-0 media ${EXAMPLE_IDS.image}`]);
    expect(rows('hero-cover')).toEqual([
      `hero-1 media ${EXAMPLE_IDS.image}`,
      `hero-1 item ${EXAMPLE_IDS.item}`,
    ]);
    expect(rows('form-default')).toEqual([`form-0 form ${EXAMPLE_IDS.form}`]);
    expect(rows('signup-form')).toEqual([`signup-form-0 form ${EXAMPLE_IDS.form}`]);
    // nl and en both link the same item: one row.
    expect(rows('rich-text')).toEqual([`rich-text-0 item ${EXAMPLE_IDS.item}`]);
    expect(rows('callout-info')).toEqual([`callout-0 item ${EXAMPLE_IDS.item}`]);
    expect(rows('faq-list')).toEqual([`faq-0 item ${EXAMPLE_IDS.item}`]);
    expect(rows('cta-band')).toEqual([`cta-0 item ${EXAMPLE_IDS.item}`]);
    expect(rows('cards-three-links')).toEqual([`cards-0 item ${EXAMPLE_IDS.item}`]);
    // Twice the same file in one block is one row; the column says `media`, as for an image.
    expect(rows('file-download-titled')).toEqual([`file-download-1 media ${EXAMPLE_IDS.document}`]);
    // The same photo twice in one gallery is one row.
    expect(rows('gallery-grid-full')).toEqual([
      `gallery-4 media ${EXAMPLE_IDS.image}`,
      `gallery-4 media ${EXAMPLE_IDS.portrait}`,
    ]);
    expect(rows('audio-plain')).toEqual([`audio-0 media ${EXAMPLE_IDS.audio}`]);
    // An event's link counts as a reference, as a card's does.
    expect(rows('timeline-newest')).toEqual([]);
    expect(rows('timeline-oldest-titled')).toEqual([`timeline-1 item ${EXAMPLE_IDS.item}`]);
    expect(rows('quote-pullquote-wide')).toEqual([]);
    expect(rows('video-youtube')).toEqual([]);
  });
});

describe('stored #8a documents', () => {
  // A revision as #8a stored it: the four original types at version 1, no new props.
  const legacy = {
    type: 'page',
    title: { nl: 'Aanmelden', en: 'Sign up' },
    defaultLocale: 'nl',
    locales: ['nl', 'en'],
    blocks: [
      { id: 'h', type: 'heading', version: 1, props: { text: { nl: 'Doe mee', en: 'Join' } } },
      { id: 's', type: 'signup-form', version: 1, props: { formId: EXAMPLE_IDS.form } },
      {
        id: 'r',
        type: 'rich-text',
        version: 1,
        props: {
          content: {
            nl: {
              type: 'doc',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hoi' }] }],
            },
            en: {
              type: 'doc',
              content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hi' }] }],
            },
          },
        },
      },
      { id: 'p', type: 'paywall', version: 1, props: {} },
    ],
    seo: { noindex: false },
    access: { level: 'members', teaser: 'marker' },
  };

  it('parses byte for byte: no new defaults appear on the original types', () => {
    expect(JSON.stringify(ContentDocument.parse(legacy))).toBe(JSON.stringify(legacy));
  });

  it('round-trips through get, revisions, diff and create-from-pattern unchanged', async () => {
    const uow = new MemoryUnitOfWork();
    const invoker = new Invoker(buildRegistry(), uow);
    const p = systemPrincipal('01900000-0000-7000-8000-00000000aaaa', 'test');
    await uow.run(p, (ctx) => ctx.forms.insert(probeForm(EXAMPLE_IDS.form)));
    const { item, revision } = await invoker.run(useCases.createItem, p, {
      slug: 'legacy',
      document: legacy as never,
    });
    const got = await invoker.run(useCases.getItem, p, { itemId: item.id });
    expect(JSON.stringify(got.revision.document)).toBe(JSON.stringify(legacy));
    const again = await invoker.run(useCases.updateItem, p, {
      itemId: item.id,
      baseRevisionId: revision.id,
      document: got.revision.document,
    });
    const { revisions } = await invoker.run(useCases.listRevisions, p, { itemId: item.id });
    expect(revisions).toHaveLength(2);
    const { changes } = await invoker.run(useCases.diffRevisions, p, {
      itemId: item.id,
      fromRevisionId: revision.id,
      toRevisionId: again.revision.id,
    });
    expect(changes).toEqual([]);
    const pattern = await invoker.run(useCases.createPattern, p, {
      name: { nl: 'Oud' },
      intendedType: 'page',
      blocks: legacy.blocks.filter((b) => b.type !== 'paywall') as never,
    });
    const copy = await invoker.run(useCases.createItem, p, {
      slug: 'legacy-copy',
      patternId: pattern.id,
      document: { ...legacy, access: { level: 'public' }, blocks: [] } as never,
    });
    const strip = (blocks: { id: string }[]) => blocks.map(({ id: _id, ...b }) => b);
    expect(strip(copy.revision.document.blocks)).toEqual(
      strip(legacy.blocks.filter((b) => b.type !== 'paywall'))
    );
  });
});

describe('entitlements', () => {
  const invoker = new Invoker(buildRegistry(), new MemoryUnitOfWork());

  it.each(BLOCK_TYPES)('%s is behind blocks.%s on item and pattern writes', async (type) => {
    const off = systemPrincipal(TENANT, 'test', {
      entitlements: { ...DEFAULT_ENTITLEMENTS, blocks: { [type]: false } },
      status: 'active',
    });
    const block = examples.find((e) => e.type === type)!.input;
    const refused = {
      code: 'limit_exceeded',
      issues: [{ message: 'entitlements.feature-off', params: { blockType: type } }],
    };
    await expect(
      invoker.run(useCases.createItem, off, {
        slug: `off-${type}`,
        document: {
          type: 'page',
          defaultLocale: 'nl',
          locales: ['nl', 'en'],
          title: { nl: 'Titel', en: 'Title' },
          blocks: [block as never],
          ...(type === 'paywall' ? { access: { level: 'members', teaser: 'marker' } } : {}),
        },
      })
    ).rejects.toMatchObject(refused);
    await expect(
      invoker.run(useCases.createPattern, off, {
        name: { nl: 'Patroon' },
        intendedType: 'page',
        blocks: [block as never],
      })
    ).rejects.toMatchObject(refused);
  });
});

// Names belong to editorial revisions, never to a visitor's block projection.
describe('editorial block names', () => {
  it.each(examples)('$type $name retains normalized names and omits them publicly', ({ input }) => {
    const named = { ...(input as object), name: { nl: '  INTERNAL-SENTINEL  ', en: ' ' } };
    const block = Block.parse(named);
    expect(block.name).toEqual({ nl: 'INTERNAL-SENTINEL' });
    expect(projectBlock(block, 'nl')).not.toHaveProperty('name');
    expect(Block.parse({ ...named, name: { nl: ' ' } }).name).toBeUndefined();
    expect(Block.safeParse({ ...named, name: { nl: 'x'.repeat(121) } }).success).toBe(false);
    expect(Block.safeParse({ ...named, name: { invalid_locale: 'Name' } }).success).toBe(false);
    expect(Block.safeParse({ ...named, unknownEnvelopeKey: true }).success).toBe(false);
  });
});
