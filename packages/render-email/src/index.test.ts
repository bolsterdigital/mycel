// The renderer's contract: one HTML and one text snapshot per block type and locale,
// built by the core from the registry examples (`emailExamples`), so a new type or a markup change
// shows in review. Beside the snapshots, the rules a mail client relies on: every style inline, no
// `<style>` or `<script>`, every link absolute, text escaped.

import { BLOCK_TYPES } from '@mycel/core';
import { emailExamples } from '@mycel/core/testing';
import { beforeAll, describe, expect, it } from 'vitest';
import { renderEmail } from './index.js';

let fixture: Awaited<ReturnType<typeof emailExamples>>;
beforeAll(async () => {
  fixture = await emailExamples();
});

/** The ids the fixture creates differ per run order only in their counters; snapshots name them. */
const stable = (s: string) =>
  s.replaceAll(fixture.imageId, '<image>').replaceAll(fixture.linkedItemId, '<item>');

describe('render-email', () => {
  for (const type of BLOCK_TYPES)
    for (const locale of ['nl', 'en'] as const)
      it(`renders ${type} in ${locale}`, () => {
        const { email } = fixture.examples.find((e) => e.type === type && e.locale === locale)!;
        const { html, text } = renderEmail(email);
        const body = html.slice(
          html.indexOf('<tr><td style="padding:28px'),
          html.lastIndexOf('<tr><td style="padding:20px 24px')
        );
        expect(stable(body)).toMatchSnapshot('html');
        expect(stable(text)).toMatchSnapshot('text');
      });

  it('shows an event date, the campaign bar and the chosen article in each mail part', () => {
    const { html, text } = renderEmail(fixture.siteContent.nl);
    expect(html).toContain('width="64%"');
    for (const word of [
      'Buurtfestival',
      'Bibliotheek',
      '3.214 van 5.000 handtekeningen',
      'Het rapport',
    ]) {
      expect(html).toContain(word);
      expect(text.toLowerCase()).toContain(word.toLowerCase());
    }
    expect(html).toContain(`${fixture.siteContent.nl.site.url}/bibliotheek`);
  });

  it('renders the header, the frame and the footer', () => {
    for (const locale of ['nl', 'en'] as const) {
      const { html, text } = renderEmail(fixture.header[locale]);
      expect(stable(html)).toMatchSnapshot(`html ${locale}`);
      expect(stable(text)).toMatchSnapshot(`text ${locale}`);
    }
  });

  it('renders the inbox preview and omits the web link for mail-only editions', () => {
    const mail = renderEmail({
      ...fixture.header.en,
      preheader: 'Preview & <text>',
      mailOnly: true,
    });
    expect(mail.html).toContain('mso-hide:all;">Preview &amp; &lt;text&gt;</div>');
    expect(mail.html).not.toContain(fixture.header.en.copy.viewInBrowser);
    expect(mail.text).not.toContain(fixture.header.en.copy.viewInBrowser);
  });

  it('puts the unsubscribe link in the footer of a mail that goes to a list, and only there', () => {
    const href = 'https://unsubscribe.invalid/recipient';
    const { html, text } = renderEmail({
      ...fixture.header.en,
      unsubscribe: { label: 'Unsubscribe from this newsletter', href },
    });
    expect(html).toContain(`<a href="${href}"`);
    expect(html).toContain('>Unsubscribe from this newsletter</a>');
    expect(text.trimEnd().endsWith(`Unsubscribe from this newsletter: ${href}`)).toBe(true);
    const plain = renderEmail(fixture.header.en);
    expect(plain.html).not.toContain('nsubscribe');
    expect(plain.text).not.toContain('nsubscribe');
  });

  it('lets a long word break, hyphenates it in a heading and keeps a data table whole', () => {
    const { html } = renderEmail({
      ...fixture.header.nl,
      title: 'De Nieuwjaarsbijeenkomst <in> Otterdam',
      blocks: fixture.examples.find((e) => e.type === 'chart' && e.locale === 'nl')!.email.blocks,
    });
    expect(html).toMatch(/<table role="presentation" width="600"[^>]*;word-break:break-word;">/);
    expect(html).toContain(
      '>De <span style="-webkit-hyphens:auto;hyphens:auto;">Nieuwjaarsbijeenkomst</span> &lt;in&gt; Otterdam</h1>'
    );
    expect(html.match(/<span style="-webkit-hyphens/g)).toHaveLength(1);
    expect(html).toMatch(/<table width="100%"[^>]*;word-break:normal;"><thead>/);
  });

  it('breaks only a long word in a data table, never a year, a date or a figure', () => {
    const chart = fixture.examples.find((e) => e.type === 'chart' && e.locale === 'nl')!.email;
    const table = {
      columns: ['Jaar', 'Energiebesparing', 'Partij <en> kandidaat'],
      rows: [
        ['2021', '1.234.567', 'Partijvoorzitter'],
        ['01-01-2026', '12', 'Kort'],
      ],
      numeric: [false, true, false],
    };
    const { html } = renderEmail({
      ...chart,
      blocks: chart.blocks.map((b) => (b.type === 'chart' ? { ...b, table } : b)),
    });
    const style = 'word-break:break-word;-webkit-hyphens:auto;hyphens:auto;';
    const broken = [...html.matchAll(new RegExp(`<span style="${style}">([^<]*)</span>`, 'g'))];
    expect(broken.map((m) => m[1])).toEqual(['Energiebesparing', 'kandidaat', 'Partijvoorzitter']);
    for (const whole of ['Jaar', '2021', '01-01-2026', '1.234.567', 'Kort'])
      expect(html).toContain(`;">${whole}</t`);
    expect(html).toContain(';">Partij &lt;en&gt; <span');
  });

  it('keeps every style inline and every link absolute', () => {
    for (const { email } of [...fixture.examples, { email: fixture.header.nl }]) {
      const { html } = renderEmail(email);
      expect(html).not.toMatch(/<style|<script|class=/i);
      for (const [, href] of html.matchAll(/(?:href|src)="([^"]*)"/g))
        expect(href).toMatch(/^(https?:\/\/|mailto:|tel:)/);
    }
  });

  it('escapes text and leaves an unsafe or unresolved link as text', () => {
    const email = {
      ...fixture.header.en,
      title: '<b>Fish & "chips"</b>',
      links: { '00000000-0000-4000-8000-000000000001': null },
      blocks: [
        {
          type: 'rich-text' as const,
          doc: {
            type: 'doc' as const,
            content: [
              {
                type: 'paragraph' as const,
                content: [
                  {
                    type: 'text' as const,
                    text: 'gone',
                    marks: [
                      {
                        type: 'link' as const,
                        attrs: { itemId: '00000000-0000-4000-8000-000000000001' },
                      },
                    ],
                  },
                  { type: 'text' as const, text: ' and ' },
                  {
                    type: 'text' as const,
                    text: 'relative',
                    marks: [{ type: 'link' as const, attrs: { href: '/agenda' } }],
                  },
                ],
              },
            ],
          },
        },
      ],
    };
    const { html, text } = renderEmail(email);
    expect(html).toContain('&lt;b&gt;Fish &amp; &quot;chips&quot;&lt;/b&gt;');
    expect(html).toContain(
      '<p style="margin:0 0 14px;">gone and <a href="https://vogelwijk.example.org/agenda"'
    );
    expect(text).toContain('gone and relative (https://vogelwijk.example.org/agenda)');
  });

  it('escapes every text of a chart and keeps its table a data table', () => {
    const hostile = '<img src=x onerror=alert(1)>&"\'';
    const { html, text } = renderEmail({
      ...fixture.header.nl,
      blocks: [
        {
          type: 'chart',
          title: hostile,
          image: {
            src: `${fixture.header.nl.site.url}/_mail/a"b.png`,
            alt: hostile,
            width: 1200,
            height: 1200,
            caption: null,
            credit: null,
          },
          table: {
            columns: [hostile, 'Aantal'],
            rows: [[hostile, '1.284']],
            numeric: [false, true],
          },
          note: hostile,
          source: hostile,
          link: { label: hostile, href: `${fixture.header.nl.webUrl}#block-a"b` },
        },
      ],
    });
    expect(html).not.toContain('<img src=x');
    // The table puts its own span around a long word; without it each text is one escaped string.
    const bare = html.replace(/<\/?span\b[^>]*>/g, '');
    expect(bare.match(/&lt;img src=x onerror=alert\(1\)&gt;&amp;&quot;&#39;/g)).toHaveLength(7);
    expect(html).toContain('#block-a&quot;b"');
    expect(html).toContain('<th scope="col"');
    expect(html).toContain('<th scope="row"');
    expect(html).not.toMatch(/<table role="presentation"[^>]*border-collapse/);
    expect(text).toContain(`${hostile}   1.284`);
  });

  it('puts the image of a chart between its title and its table, and does without one', () => {
    const { email } = fixture.examples.find((e) => e.type === 'chart' && e.locale === 'nl')!;
    const [chart] = email.blocks;
    if (chart?.type !== 'chart' || !chart.image) throw new Error('fixture');
    const { html, text } = renderEmail(email);
    const at = (s: string) => html.indexOf(s);
    const img = `<img src="${chart.image.src}" alt="${chart.image.alt}" width="552"`;
    expect(at(img)).toBeGreaterThan(at(`>${chart.title}</h2>`));
    expect(at('<th scope="col"')).toBeGreaterThan(at(img));

    // The text part has the table for its image, so it is the same without one.
    const without = renderEmail({ ...email, blocks: [{ ...chart, image: null }] });
    expect(without.html).not.toContain('<img');
    expect(without.html).toContain('<th scope="col"');
    expect(without.text).toBe(text);
  });

  it('gives a passage in another language its own lang and dir, and the text only its words', () => {
    const email = {
      ...fixture.header.nl,
      blocks: [
        {
          type: 'rich-text' as const,
          doc: {
            type: 'doc' as const,
            content: [
              {
                type: 'paragraph' as const,
                content: [
                  { type: 'text' as const, text: 'Zij zei ' },
                  {
                    type: 'text' as const,
                    text: 'شكرا',
                    marks: [{ type: 'lang' as const, attrs: { lang: 'ar' } }],
                  },
                ],
              },
            ],
          },
        },
      ],
    };
    const { html, text } = renderEmail(email);
    expect(html).toContain('<html lang="nl" dir="ltr">');
    expect(html).toContain('Zij zei <span lang="ar" dir="rtl">شكرا</span>');
    expect(text).toContain('Zij zei شكرا');
  });
});
