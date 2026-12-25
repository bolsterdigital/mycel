// A row at rest and its advice: the server's first line and the one the screen's script
// writes while someone types come from two places, so they are held together here.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { createRawSnippet } from 'svelte';
import { rowLength, wordsIn } from '@mycel/core';
import { countWords, lengthLine } from '../../../../static/_admin/row-length.js';
import BlockRow from './BlockRow.svelte';

const view = {
  kind: 'row' as const,
  title: 'Buiten beginnen',
  titleFrom: 'b.r.p.title.nl',
  html: '<p>Op straat.</p>',
  proseFrom: 'b.r.p.body.nl.editor',
  action: { label: '', from: 'b.r.p.actions.0.label.nl' },
  imageFrom: 'b.r.p.image.mediaId',
  words: 12,
};
const picture = createRawSnippet(() => ({ render: () => '<figure>beeld</figure>' }));
const html = (props: object) =>
  render(BlockRow, { props: { view, wide: true, locale: 'nl', ...props } }).body;

describe('BlockRow', () => {
  it('sets the title with the text beside an image, and beside the text without one', () => {
    const beside = html({ picture });
    expect(beside.match(/class="ui-block-text"/g)).toHaveLength(1);
    expect(beside.indexOf('Op straat')).toBeLessThan(beside.indexOf('beeld'));
    expect(html({}).match(/class="ui-block-text"/g)).toHaveLength(2);
  });

  it('advises by what stands beside the text, and only on a wide page', () => {
    expect(html({ picture })).toContain('Weinig tekst naast dit beeld (12 woorden).');
    expect(html({})).toContain('Weinig tekst naast deze kop (12 woorden).');
    const long = { view: { ...view, words: 120 }, picture };
    expect(html(long)).toContain('Veel tekst naast dit beeld (120 woorden).');
    expect(html({ view: { ...view, words: 50 }, picture })).toMatch(/data-row-length[^>]* hidden/);
    expect(html({ picture, wide: false })).not.toContain('data-row-length');
  });
});

describe('the script that follows the typing', () => {
  const LINES = {
    'content.row.few-beside-image': 'fewBesideImage',
    'content.row.few-beside-title': 'fewBesideTitle',
    'content.row.many-beside-image': 'manyBesideImage',
  };
  it('gives the advice core gives, at every length', () => {
    for (const image of [true, false])
      for (let n = 0; n <= 120; n++) {
        const core = rowLength(n, image);
        expect(lengthLine(n, image, 30, 80), `${n}`).toBe(core && LINES[core]);
      }
  });

  it('counts words as core does', () => {
    for (const text of ['', 'Een zin - met één streepje.', "auto's  en\u00a0e-mail 24/7 …"]) {
      const content = [{ type: 'paragraph' as const, content: [{ type: 'text' as const, text }] }];
      expect(countWords(text), text).toBe(wordsIn({ type: 'doc', content }));
    }
  });
});
