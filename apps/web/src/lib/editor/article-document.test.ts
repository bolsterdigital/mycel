// Every registry block example is an editor fixture: adding a block cannot silently make the
// article editor lossy for its props, variants, ids or translations (ADR 020.5).
import { describe, expect, it } from 'vitest';
import { getSchema } from '@tiptap/core';
import {
  BLOCK_DEFINITIONS,
  BLOCK_TYPES,
  Block,
  ContentDocument,
  readinessIssues,
} from '@mycel/core';
import {
  fromArticleEditor,
  toArticleEditor,
  toTiptap,
  fromTiptap,
  removedArticleCards,
} from './article-document.js';
import { articleExtensions, langTag, proseExtensions } from './article-extensions.js';

const editorSchema = getSchema(articleExtensions);
const throughEditorSchema = (document: ContentDocument, locale: string) =>
  editorSchema.nodeFromJSON(toArticleEditor(document, locale)).toJSON();

const blocks = BLOCK_TYPES.flatMap((type) =>
  BLOCK_DEFINITIONS[type].examples.map((example, i) =>
    Block.parse({
      id: `${type}-${i}`,
      type,
      version: BLOCK_DEFINITIONS[type].version,
      props: example.props,
    })
  )
);
const base = (block: (typeof blocks)[number]) =>
  ContentDocument.parse({
    type: 'article',
    defaultLocale: 'nl',
    locales: ['nl', 'en'],
    title: { nl: 'Artikel', en: 'Article' },
    blocks: [block],
    seo: {},
    access: block.type === 'paywall' ? { level: 'members', teaser: 'marker' } : { level: 'public' },
  });

it('keeps a passage in another language through the editor schema, with its tag as stored', () => {
  const content = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Een ' },
          {
            type: 'text',
            text: 'raison d’être',
            marks: [{ type: 'italic' }, { type: 'lang', attrs: { lang: 'fr' } }],
          },
        ],
      },
    ],
  };
  const through = getSchema(proseExtensions).nodeFromJSON(toTiptap(content));
  through.check();
  expect(fromTiptap(through.toJSON())).toEqual(content);
});

it('reads a language tag from HTML as the core stores it, or not at all', () => {
  expect(langTag('en-us')).toBe('en-US');
  expect(langTag('NL')).toBe('nl');
  expect(langTag('zh-Hant-TW')).toBe('zh');
  for (const raw of [null, '', 'x-klingon', 'not a tag'])
    expect(langTag(raw), String(raw)).toBe(null);
});

it('the inline page schema keeps all prose at the document root without article wrappers', () => {
  const content = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'First paragraph' }] },
      { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: 'Section' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Last paragraph' }] },
    ],
  };
  const schema = getSchema(proseExtensions);
  const through = schema.nodeFromJSON(toTiptap(content));
  through.check();
  expect(fromTiptap(through.toJSON())).toEqual(content);
  expect(schema.nodes.mycelProse).toBeUndefined();
  expect(schema.nodes.mycelCard).toBeUndefined();
});

describe('article editor document', () => {
  it.each(blocks.map((block) => [block.id, block] as const))(
    '%s survives a round trip in both locales',
    (_name, block) => {
      const document = base({ ...block, name: { nl: 'Interne naam', en: 'Internal name' } });
      for (const locale of ['nl', 'en']) {
        const editor = throughEditorSchema(document, locale);
        expect(fromArticleEditor(document, locale, editor)).toEqual(document);
      }
    }
  );

  it.each([undefined, 1, 3])(
    'keeps a numbered list start of %s, marks, block id and the other locale through TipTap',
    (start) => {
      const prose = blocks.find((block) => block.type === 'rich-text')!;
      const document = ContentDocument.parse({
        ...base(prose),
        blocks: [
          {
            ...prose,
            props: {
              content: {
                nl: {
                  type: 'doc',
                  content: [
                    {
                      type: 'ordered_list',
                      ...(start === undefined ? {} : { attrs: { start } }),
                      content: [
                        {
                          type: 'list_item',
                          content: [
                            {
                              type: 'paragraph',
                              content: [
                                { type: 'text', text: 'Derde', marks: [{ type: 'bold' }] },
                                { type: 'text', text: ' punt' },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
                en: {
                  type: 'doc',
                  content: [
                    { type: 'paragraph', content: [{ type: 'text', text: 'Third point' }] },
                  ],
                },
              },
            },
          },
        ],
      });
      const actual = throughEditorSchema(document, 'nl');
      expect(actual.content[0]?.content?.[0]?.attrs).toEqual({
        start: start ?? 1,
        type: null,
        mycelExplicitStart: start === 1 ? true : null,
      });
      expect(fromArticleEditor(document, 'nl', actual)).toEqual(document);
      actual.content[0]!.content![0]!.content![0]!.content![0]!.content![0]!.text = 'Gewijzigd';
      const edited = fromArticleEditor(document, 'nl', actual);
      expect(edited.blocks[0]?.id).toBe(document.blocks[0]?.id);
      const editedProse = edited.blocks[0];
      const originalProse = document.blocks[0];
      if (editedProse?.type !== 'rich-text' || originalProse?.type !== 'rich-text')
        throw new Error('Expected rich-text block');
      expect(editedProse.props.content.en).toEqual(originalProse.props.content.en);
      const editedList = editedProse.props.content.nl?.content[0];
      if (editedList?.type !== 'ordered_list') throw new Error('Expected ordered list');
      expect(editedList.attrs).toEqual(start === undefined ? undefined : { start });
      actual.content[0]!.content![0]!.attrs.unexpected = true;
      expect(() => fromArticleEditor(document, 'nl', actual)).toThrow('Unrecognized key');
    }
  );

  it('preserves order and refuses missing, duplicate and invented block ids', () => {
    const document = ContentDocument.parse({ ...base(blocks[0]!), blocks: [blocks[0], blocks[1]] });
    const editor = toArticleEditor(document, 'nl');
    expect(
      fromArticleEditor(document, 'nl', { ...editor, content: [...editor.content].reverse() })
        .blocks
    ).toEqual([blocks[1], blocks[0]]);
    expect(() =>
      fromArticleEditor(document, 'nl', { ...editor, content: editor.content.slice(1) })
    ).toThrow('missing');
    expect(() =>
      fromArticleEditor(document, 'nl', {
        ...editor,
        content: [editor.content[0], editor.content[0]],
      })
    ).toThrow('identity');
    expect(() =>
      fromArticleEditor(document, 'nl', {
        ...editor,
        content: [{ ...editor.content[0], attrs: { blockId: 'invented' } }, editor.content[1]],
      })
    ).toThrow('Unknown');
  });

  it('accepts only explicit card removal, clears it on undo, and refuses unexplained loss', () => {
    const quote = blocks.find((block) => block.type === 'quote')!;
    const document = base(quote);
    const before = toArticleEditor(document, 'nl');
    const after = { type: 'doc' as const, content: [] };
    const removedCardIds = removedArticleCards(before, after, [], true);
    expect(removedCardIds).toEqual([quote.id]);
    expect(fromArticleEditor(document, 'nl', { ...after, removedCardIds }).blocks).toEqual([]);
    expect(removedArticleCards(after, before, removedCardIds, true)).toEqual([]);
    expect(fromArticleEditor(document, 'nl', before)).toEqual(document);
    expect(removedArticleCards(before, after, [], false)).toEqual([]);
    expect(() => fromArticleEditor(document, 'nl', after)).toThrow('missing');
    expect(() =>
      fromArticleEditor(document, 'nl', { ...after, removedCardIds: ['unknown'] })
    ).toThrow('Invalid card removal');
    expect(() => fromArticleEditor(document, 'nl', { ...after, removedCardIds: 'all' })).toThrow(
      'Invalid card removal'
    );
    const prose = blocks.find((block) => block.type === 'rich-text')!;
    expect(() =>
      fromArticleEditor(base(prose), 'nl', { ...after, removedCardIds: [prose.id] })
    ).toThrow('Invalid card removal');
  });

  it('takes the teaser along when the only paywall is removed', () => {
    const paywall = blocks.find((block) => block.type === 'paywall')!;
    const document = base(paywall);
    const after = { type: 'doc' as const, content: [], removedCardIds: [paywall.id] };
    const saved = fromArticleEditor(document, 'nl', after);
    expect(saved.blocks).toEqual([]);
    expect(saved.access).toEqual({ level: 'members', teaser: 'lead' });
    expect(fromArticleEditor(document, 'nl', toArticleEditor(document, 'nl'))).toEqual(document);
  });

  it('normalizes prose brought together by a removed card without losing translations', () => {
    const prose = blocks.find((block) => block.type === 'rich-text')!;
    const quote = blocks.find((block) => block.type === 'quote')!;
    const second = { ...prose, id: 'second-prose' };
    const document = ContentDocument.parse({ ...base(prose), blocks: [prose, quote, second] });
    const editor = toArticleEditor(document, 'nl');
    const saved = fromArticleEditor(document, 'nl', {
      ...editor,
      content: editor.content.filter((node) => node.attrs.blockId !== quote.id),
      removedCardIds: [quote.id],
    });
    expect(saved.blocks).toHaveLength(1);
    expect(saved.blocks[0]?.id).toBe(prose.id);
    if (prose.type !== 'rich-text' || saved.blocks[0]?.type !== 'rich-text')
      throw new Error('prose');
    for (const locale of Object.keys(prose.props.content))
      expect(saved.blocks[0].props.content[locale]?.content).toEqual([
        ...prose.props.content[locale]!.content,
        ...prose.props.content[locale]!.content,
      ]);
  });

  it('accepts a validated new quote card and a new prose block without changing other locales', () => {
    const document = base(blocks.find((block) => block.type === 'rich-text')!);
    const editor = toArticleEditor(document, 'nl');
    const quote = {
      id: 'imported-quote',
      type: 'quote',
      version: 1,
      props: {
        text: { nl: 'Een citaat' },
        attribution: { name: 'De bron' },
      },
    };
    editor.content.push({ type: 'mycelCard', attrs: { blockId: quote.id, newBlock: quote } });
    editor.content.push({
      type: 'mycelProse',
      attrs: {
        blockId: 'new-prose',
        newBlock: { id: 'new-prose', type: 'rich-text', version: 1, props: { content: {} } },
      },
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Na het citaat' }] }],
    });
    const saved = fromArticleEditor(document, 'nl', editor);
    expect(saved.blocks.map((block) => block.id)).toEqual([
      document.blocks[0]!.id,
      quote.id,
      'new-prose',
    ]);
    expect(saved.blocks[0]).toEqual(document.blocks[0]);
    expect(saved.blocks[2]?.type).toBe('rich-text');
  });

  it('copies a saved card in every language, and takes no words for it from the browser', () => {
    const quote = Block.parse({
      id: 'q',
      type: 'quote',
      version: 1,
      props: { text: { nl: 'Citaat', en: 'Quote' }, attribution: { name: 'Bron' } },
    });
    const document = base(quote);
    const editor = toArticleEditor(document, 'nl');
    const copy = (copyOf: string, more = {}) => ({
      ...editor,
      content: [
        ...editor.content,
        { type: 'mycelCard' as const, attrs: { blockId: 'copy', copyOf, ...more } },
      ],
    });
    const twice = [quote, { ...quote, id: 'copy' }];
    expect(fromArticleEditor(document, 'nl', copy('q')).blocks).toEqual(twice);
    const forged = { newBlock: { ...quote, id: 'copy', props: { text: { nl: 'Anders' } } } };
    expect(fromArticleEditor(document, 'nl', copy('q', forged)).blocks).toEqual(twice);
    expect(() => fromArticleEditor(document, 'nl', copy('elsewhere'))).toThrow('Unknown');
  });

  // #142: an emptied block. Readiness is the third regression: the two cases that used to end in a
  // blank document or a refused publish.
  describe('an emptied prose block', () => {
    const words = (text: string) => ({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
    });
    const blankNode = [{ type: 'paragraph' }];
    const quote = (id: string) =>
      Block.parse({
        id,
        type: 'quote',
        version: 1,
        props: { text: { nl: 'Citaat' }, attribution: { name: 'Bron' } },
      });
    const article = (blocks: unknown[], locales = ['nl', 'en']) =>
      ContentDocument.parse({
        type: 'article',
        defaultLocale: 'nl',
        locales,
        title: Object.fromEntries(locales.map((l) => [l, 'Artikel'])),
        blocks,
        seo: {},
        access: { level: 'public' },
      });
    const prose = (content: Record<string, unknown>) =>
      Block.parse({ id: 'prose', type: 'rich-text', version: 1, props: { content } });
    const emptied = (document: ContentDocument, locale: string) => {
      const editor = toArticleEditor(document, locale);
      for (const node of editor.content)
        if (node.type === 'mycelProse') node.content = blankNode as never;
      return fromArticleEditor(document, locale, editor);
    };

    it('loses its locale while another has words, so that locale shows through', () => {
      const document = article([prose({ nl: words('Nederlands'), en: words('English') })]);
      const saved = emptied(document, 'en');
      const content = (saved.blocks[0]!.props as { content: Record<string, unknown> }).content;
      expect(content).toEqual({ nl: words('Nederlands') });
      expect(readinessIssues(saved, 'nl')).toEqual([]);
      expect(readinessIssues(saved, 'en').map((i) => i.message)).toEqual([
        'content.publish.missing-translation',
      ]);
      const reopened = toArticleEditor(saved, 'en').content[0]!;
      expect(reopened.attrs.showThrough).toEqual({ locale: 'nl', text: 'Nederlands' });
      // The hint is not the value: the editor holds nothing and saving it again changes nothing.
      expect(reopened.content).toEqual(blankNode);
      expect(fromArticleEditor(saved, 'en', toArticleEditor(saved, 'en'))).toEqual(saved);
    });

    it('goes in the only locale it has, and that article publishes', () => {
      const document = article(
        [quote('one'), prose({ nl: words('Wordt leeg') }), quote('two')],
        ['nl']
      );
      const saved = emptied(document, 'nl');
      expect(saved.blocks.map((block) => block.id)).toEqual(['one', 'two']);
      expect(readinessIssues(saved, 'nl')).toEqual([]);
    });

    it('goes when only blank documents are left, so an old blank cannot hold it', () => {
      const document = article([
        prose({ nl: { type: 'doc', content: blankNode }, en: words('x') }),
      ]);
      expect(emptied(document, 'en').blocks).toEqual([]);
    });

    it('a new block nobody wrote in is not stored', () => {
      const document = article([quote('one')]);
      const editor = toArticleEditor(document, 'nl');
      editor.content.push({
        type: 'mycelProse',
        attrs: {
          blockId: 'typed',
          newBlock: { id: 'typed', type: 'rich-text', version: 1, props: { content: {} } },
        },
        content: blankNode as never,
      });
      expect(fromArticleEditor(document, 'nl', editor).blocks.map((b) => b.id)).toEqual(['one']);
    });

    it('keeps the empty lines inside a block with words', () => {
      const content = {
        type: 'doc',
        content: [...words('Een').content, { type: 'paragraph' }, ...words('Twee').content],
      };
      const document = article([prose({ nl: words('Oud') })], ['nl']);
      const editor = toArticleEditor(document, 'nl');
      editor.content[0]!.content = content.content as never;
      const saved = fromArticleEditor(document, 'nl', editor);
      expect((saved.blocks[0]!.props as { content: unknown }).content).toEqual({ nl: content });
    });

    // Typing or pasting over everything, cutting, and selecting across a card take the block itself
    // out of the writer. Only a card needs the writer's word for that (`removedCardIds`).
    describe('that left the writer', () => {
      const text = (id: string, content: Record<string, string>) =>
        Block.parse({
          id,
          type: 'rich-text',
          version: 1,
          props: {
            content: Object.fromEntries(Object.entries(content).map(([l, t]) => [l, words(t)])),
          },
        });
      const node = (id: string, said: string, more = {}) => ({
        type: 'mycelProse',
        attrs: { blockId: id, ...more },
        content: words(said).content,
      });
      const fresh = (id: string, said: string) =>
        node(id, said, { newBlock: { id, type: 'rich-text', version: 1, props: { content: {} } } });
      const save = (
        document: ContentDocument,
        locale: string,
        content: unknown[],
        removedCardIds: string[] = []
      ) =>
        fromArticleEditor(document, locale, { type: 'doc', content, removedCardIds }).blocks.map(
          (block) =>
            block.type === 'rich-text'
              ? [
                  block.id,
                  Object.fromEntries(
                    Object.entries(block.props.content).map(([l, doc]) => [
                      l,
                      doc.content.map(
                        (p) => (p as { content: { text: string }[] }).content[0]!.text
                      ),
                    ])
                  ),
                ]
              : block.id
        );
      const both = article([
        text('a', { nl: 'Een', en: 'One' }),
        quote('q'),
        text('b', { nl: 'Twee', en: 'Two' }),
      ]);
      const all = { en: ['One', 'Two'] };

      it('leaves its other language with the text that took its place', () => {
        expect(save(both, 'nl', [node('a', 'Nieuw')], ['q'])).toEqual([
          ['a', { nl: ['Nieuw'], ...all }],
        ]);
        // Also when the new text came as a block of its own: the first id stays (ADR 020 rule 4).
        expect(save(both, 'nl', [fresh('new', 'Nieuw')], ['q'])).toEqual([
          ['a', { nl: ['Nieuw'], ...all }],
        ]);
        expect(save(both, 'nl', [node('b', 'Nieuw')], ['q'])).toEqual([
          ['a', { nl: ['Nieuw'], ...all }],
        ]);
      });

      it('leaves its other language when nothing took its place', () => {
        expect(save(both, 'nl', [], ['q'])).toEqual([['a', all]]);
      });

      it('stays where it stood while the cards around it stay', () => {
        const document = article([quote('p'), text('a', { nl: 'Een', en: 'One' }), quote('q')]);
        const cards = toArticleEditor(document, 'nl').content.filter((n) => n.type === 'mycelCard');
        expect(save(document, 'nl', cards)).toEqual(['p', ['a', { en: ['One'] }], 'q']);
      });

      it('goes for good in the only language it has', () => {
        const document = article([text('a', { nl: 'Een' }), quote('q'), text('b', { nl: 'Twee' })]);
        expect(save(document, 'nl', [fresh('new', 'Nieuw')], ['q'])).toEqual([
          ['new', { nl: ['Nieuw'] }],
        ]);
        expect(save(document, 'nl', [], ['q'])).toEqual([]);
      });

      it('keeps every word of a translation that was not finished', () => {
        const last = article([
          text('a', { nl: 'Een' }),
          quote('q'),
          text('b', { nl: 'Twee', en: 'Two' }),
        ]);
        expect(save(last, 'nl', [node('a', 'Nieuw')], ['q'])).toEqual([
          ['a', { nl: ['Nieuw'], en: ['Two'] }],
        ]);
        const first = article([
          text('a', { nl: 'Een', en: 'One' }),
          quote('q'),
          text('b', { nl: 'Twee' }),
        ]);
        expect(save(first, 'en', [node('a', 'New')], ['q'])).toEqual([
          ['a', { nl: ['Een', 'Twee'], en: ['New'] }],
        ]);
      });

      it('is the same as emptied while its line still stands there', () => {
        const blank = { ...node('a', ''), content: blankNode };
        expect(save(both, 'nl', [blank, node('b', 'Twee')], ['q'])).toEqual([
          ['a', { nl: ['Twee'], ...all }],
        ]);
        expect(
          save(both, 'nl', [node('a', 'Een'), { ...blank, attrs: { blockId: 'b' } }], ['q'])
        ).toEqual([['a', { nl: ['Een'], ...all }]]);
      });

      it('takes no card along, and joins no text whose translation is missing', () => {
        expect(() => save(both, 'nl', [node('a', 'Nieuw')])).toThrow('missing');
        // Nobody emptied the English of `b`: joined, the gap would pass for a finished translation.
        const gap = article([
          text('a', { nl: 'Een', en: 'One' }),
          quote('q'),
          text('b', { nl: 'Twee' }),
        ]);
        const english = toArticleEditor(gap, 'en').content.filter((n) => n.type === 'mycelProse');
        expect(() => save(gap, 'en', english, ['q'])).toThrow('merge-ambiguous');
        // Nor when an emptied text joined the first of the two.
        const three = article([text('z', { nl: 'Nul', en: 'Zero' }), quote('p'), ...gap.blocks]);
        const without = [node('a', 'Een'), node('b', 'Twee')];
        expect(() => save(three, 'nl', without, ['p', 'q'])).toThrow('merge-ambiguous');
      });
    });

    it('shows the default locale first, and shortens what it shows', () => {
      const long = 'woord '.repeat(100).trim();
      const document = article(
        [prose({ de: words('Deutsch'), nl: words(long) })],
        ['nl', 'en', 'de']
      );
      const through = toArticleEditor(document, 'en').content[0]!.attrs.showThrough!;
      expect(through.locale).toBe('nl');
      expect(through.text.length).toBeLessThanOrEqual(201);
      expect(through.text.endsWith('…')).toBe(true);
    });
  });
});
