// The comparison an editor reads: changed words with their surroundings, one row per text however
// many paths core names, and never an id or a setting's internal name.

import { describe, expect, it } from 'vitest';
import { ContentDocument } from '@mycel/core';
import { changeRows } from './changes.js';
import { changedPassages } from './words.js';

const paragraph = (text: string, marks?: { type: string }[]) => ({
  type: 'paragraph',
  content: [{ type: 'text', text, ...(marks ? { marks } : {}) }],
});
const prose = (...content: unknown[]) => ({
  id: 'body',
  type: 'rich-text',
  version: 1,
  props: { content: { nl: { type: 'doc', content } } },
});
const heading = (id: string, nl: string) => ({
  id,
  type: 'heading',
  version: 1,
  props: { text: { nl } },
});
const page = (title: string, blocks: unknown[], more = {}) =>
  ContentDocument.parse({
    type: 'page',
    defaultLocale: 'nl',
    locales: ['nl'],
    title: { nl: title },
    blocks,
    ...more,
  });
const words = (text: string) => ({ kind: 'same', text });

describe('changedPassages', () => {
  it('marks the words that changed and keeps a few around them', () => {
    const long = Array.from({ length: 20 }, (_, i) => `w${i}`).join(' ');
    expect(changedPassages([`${long} oud einde`], [`${long} nieuw einde`])).toEqual([
      [
        words(`… ${long.split(' ').slice(-8).join(' ')}`),
        { kind: 'removed', text: 'oud' },
        { kind: 'added', text: 'nieuw' },
        words('einde'),
      ],
    ]);
  });

  it('shows an added paragraph alone, and nothing for equal texts', () => {
    expect(changedPassages(['een', 'twee'], ['een', 'extra', 'twee'])).toEqual([
      [{ kind: 'added', text: 'extra' }],
    ]);
    expect(changedPassages(['een'], ['een'])).toEqual([]);
  });

  it('rebuilds both texts from its segments, whatever changed', () => {
    const [a, b] = ['de kat zat op de mat', 'een kat zat stil op de rode mat'];
    const [passage] = changedPassages([a], [b]);
    const side = (kind: string) =>
      passage!
        .filter((s) => s.kind === 'same' || s.kind === kind)
        .map((s) => s.text)
        .join(' ');
    expect(side('removed')).toBe(a);
    expect(side('added')).toBe(b);
  });

  it('gives up on words, not on time, for two long texts without a paragraph in common', () => {
    const text = (w: string) => Array.from({ length: 3000 }, (_, i) => `${w}${i}`).join(' ');
    expect(changedPassages([text('a')], [text('b')])[0]!.map((s) => s.kind)).toEqual([
      'removed',
      'added',
    ]);
  });
});

describe('changeRows', () => {
  // Core's paths, as `content.revision.diff` gives them for these documents.
  const at = (...paths: string[]) => paths.map((path) => ({ path }));

  it('makes one row of a text, also when a paragraph in front moved every later path', () => {
    const before = page('Titel', [prose(paragraph('Eerste.'), paragraph('Tweede zin.'))]);
    const after = page('Titel', [
      prose(paragraph('Nieuw.'), paragraph('Eerste.'), paragraph('Tweede zin, langer.')),
    ]);
    const text = 'blocks[id=body].props.content.nl.content';
    expect(
      changeRows(at(`${text}[0].content[0].text`, `${text}[1].content[0].text`), before, after)
    ).toEqual([
      {
        path: 'blocks[id=body].props.content.nl',
        label: 'admin.content.conflict.field.block',
        params: { n: '1', locale: 'nl' },
        blockType: 'rich-text',
        kind: 'words',
        passages: [
          [{ kind: 'added', text: 'Nieuw.' }],
          [
            words('Tweede'),
            { kind: 'removed', text: 'zin.' },
            { kind: 'added', text: 'zin, langer.' },
          ],
        ],
      },
    ]);
  });

  it('names a removed block by where it stood, with its words', () => {
    const rows = changeRows(
      at('title.nl', 'blocks[id=b]'),
      page('Oud', [heading('a', 'Blijft'), heading('b', 'Gaat weg')]),
      page('Nieuw', [heading('a', 'Blijft')])
    );
    expect(rows).toMatchObject([
      { label: 'admin.content.field.title', params: { locale: 'nl' }, kind: 'words' },
      { params: { n: '2' }, blockType: 'heading', passages: [[{ kind: 'removed' }]] },
    ]);
    expect(rows[1]!.passages[0]![0]!.text).toBe('Gaat weg');
  });

  it('names a field that was empty before, and no field by its internal name', () => {
    const rows = changeRows(
      at('featured', 'seo.title', 'showDate'),
      page('T', []),
      page('T', [], { seo: { title: { nl: 'Kort' } }, featured: { title: { nl: 'Kaart' } } })
    );
    expect(rows.map((r) => [r.label, r.passages[0]?.[0]?.text])).toEqual([
      ['admin.content.field.featuredTitle', 'Kaart'],
      ['admin.content.field.seoTitle', 'Kort'],
      ['admin.content.revisions.otherField', undefined],
    ]);
  });

  it('says what kind of change it was when there are no words to show', () => {
    const [id, other] = ['a', 'b'].map((c) => `01900000-0000-7000-8000-00000000000${c}`);
    const rows = changeRows(
      at(
        'blocks#order',
        'blocks[id=body].props.content.nl.content[0].content[0].marks',
        'featuredImageId'
      ),
      page('T', [prose(paragraph('Zelfde.'))], { featuredImageId: id }),
      page('T', [prose(paragraph('Zelfde.', [{ type: 'bold' }]))], { featuredImageId: other })
    );
    expect(rows.map((r) => [r.kind, r.passages.length])).toEqual([
      ['order', 0],
      ['markup', 0],
      ['setting', 0],
    ]);
  });
});
