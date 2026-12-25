// What a row says about its text: advice about the length per locale, only where it stands side by
// side, and where the row is offered. What a row looks like is held by the web renderer's gates.
import { describe, expect, it } from 'vitest';
import { insertableBlockTypes } from '../blocks.js';
import { RichTextDoc, wordsIn } from '../rich-text.js';
import { rowLengthWarnings } from './row.js';

const doc = (...paragraphs: string[]) =>
  RichTextDoc.parse({
    type: 'doc',
    content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
  });
const words = (n: number) => doc(Array.from({ length: n }, () => 'woord').join(' '));
const wide = { presentation: { layout: 'frame' } };
const row = (body: Record<string, RichTextDoc>, image = true) => ({
  id: 'rij',
  type: 'row',
  props: { body, ...(image ? { image: {} } : {}) },
});

describe('wordsIn', () => {
  it('counts what a reader calls a word, across paragraphs, lists and line breaks', () => {
    expect(wordsIn(undefined)).toBe(0);
    expect(wordsIn(doc('Een zin - met een streepje.', 'En nog 1.'))).toBe(8);
    const text = (t: string) => ({ type: 'text', text: t });
    const mixed = RichTextDoc.parse({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [text('Kop')] },
        {
          type: 'paragraph',
          content: [text('half'), text('vet'), { type: 'hard_break' }, text('en')],
        },
        {
          type: 'bullet_list',
          content: ['een', 'twee'].map((t) => ({
            type: 'list_item',
            content: [{ type: 'paragraph', content: [text(t)] }],
          })),
        },
      ],
    });
    expect(wordsIn(mixed)).toBe(5);
  });
});

describe('rowLengthWarnings', () => {
  const messages = (n: number, image = true) =>
    rowLengthWarnings({ ...wide, blocks: [row(n ? { nl: words(n) } : {}, image)] }, 'nl').map(
      (w) => w.message
    );

  it('advises under 30 words, and above 80 only beside an image', () => {
    expect(messages(29)).toEqual(['content.row.few-beside-image']);
    for (const n of [0, 30, 80]) expect(messages(n), String(n)).toEqual([]);
    expect(messages(81)).toEqual(['content.row.many-beside-image']);
    expect(messages(29, false)).toEqual(['content.row.few-beside-title']);
    expect(messages(160, false)).toEqual([]);
  });

  it('counts each locale on its own and names the text it is about', () => {
    const blocks = [row({ nl: words(12), en: words(40) })];
    expect(rowLengthWarnings({ ...wide, blocks }, 'nl')).toEqual([
      {
        path: 'blocks.0.props.body',
        blockId: 'rij',
        message: 'content.row.few-beside-image',
        params: { words: '12' },
      },
    ]);
    for (const locale of ['en', 'fr'])
      expect(rowLengthWarnings({ ...wide, blocks }, locale)).toEqual([]);
  });

  it('says nothing in the reading layout, where nothing stands beside the text', () => {
    const blocks = [row({ nl: words(12) })];
    expect(rowLengthWarnings({ blocks }, 'nl')).toEqual([]);
    expect(rowLengthWarnings({ blocks, presentation: { header: 'cover' } }, 'nl')).toEqual([]);
  });
});

describe('insertableBlockTypes', () => {
  it('offers a row on a page in the frame layout only, and one paywall', () => {
    expect(insertableBlockTypes({ ...wide, blocks: [] })).toContain('row');
    expect(insertableBlockTypes({ blocks: [] })).not.toContain('row');
    expect(insertableBlockTypes({ blocks: [] })).toContain('paywall');
    expect(insertableBlockTypes({ blocks: [{ type: 'paywall' }] })).not.toContain('paywall');
  });
});
