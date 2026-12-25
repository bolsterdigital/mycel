// The standard long read is built per request for the locales an item starts with (the admin's
// new-article form sends its blocks, not a saved pattern), so every localised value must carry
// exactly those locales and nothing else. Saving and applying the factories against a database
// is covered in media-references.test.ts.
import { describe, expect, it } from 'vitest';
import { rowLengthWarnings } from './blocks/row.js';
import { aboutPattern, longReadPattern } from './patterns.js';

const localeKeys = (blocks: ReturnType<typeof longReadPattern>['blocks']) =>
  blocks.map((b) => {
    const props = b.props as Record<string, unknown>;
    const map = (props.content ?? props.text) as Record<string, unknown>;
    return Object.keys(map).sort();
  });

describe('longReadPattern', () => {
  it('is prose, a pull quote and prose, meant for an article', () => {
    const p = longReadPattern();
    expect(p.intendedType).toBe('article');
    expect(p.blocks.map((b) => b.type)).toEqual(['rich-text', 'quote', 'rich-text']);
    expect(localeKeys(p.blocks)).toEqual([
      ['en', 'nl'],
      ['en', 'nl'],
      ['en', 'nl'],
    ]);
  });

  it('carries only the requested locales, with the copy of each', () => {
    const nl = longReadPattern(['nl']);
    expect(localeKeys(nl.blocks)).toEqual([['nl'], ['nl'], ['nl']]);
    expect((nl.blocks[1]!.props as { text: Record<string, string> }).text.nl).toBe(
      'Een zin uit het verhaal die de lezer verder laat lezen.'
    );

    const en = longReadPattern(['en']);
    expect(localeKeys(en.blocks)).toEqual([['en'], ['en'], ['en']]);
    expect((en.blocks[1]!.props as { text: Record<string, string> }).text.en).toBe(
      'A sentence from the story that makes the reader want to read on.'
    );
  });

  it('gives its blocks no id, so applying it never reuses one', () => {
    expect(longReadPattern(['nl']).blocks.every((b) => !('id' in b) || b.id === undefined)).toBe(
      true
    );
  });
});

describe('aboutPattern', () => {
  it('is rows without an image, meant for a page, in the requested locales only', () => {
    const { intendedType, blocks } = aboutPattern(['nl']);
    expect(intendedType).toBe('page');
    expect(new Set(blocks.map((b) => b.type))).toEqual(new Set(['row']));
    for (const { props } of blocks) {
      expect(Object.keys((props as { title: object }).title)).toEqual(['nl']);
      expect(Object.keys((props as { body: object }).body)).toEqual(['nl']);
      expect(props).not.toHaveProperty('image');
    }
  });

  it.each(['nl', 'en'])('starts without advice about the length of its texts in %s', (locale) => {
    const blocks = aboutPattern([locale]).blocks.map((b, i) => ({ ...b, id: `b${i}` }));
    const image = { mediaId: 'm' };
    for (const list of [blocks, blocks.map((b) => ({ ...b, props: { ...b.props, image } }))])
      expect(
        rowLengthWarnings({ blocks: list, presentation: { layout: 'frame' } }, locale)
      ).toEqual([]);
  });
});
