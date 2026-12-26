// The chart image against the real chart core, fontkitten and sharp: a PNG of the asked size in the
// site's light colours, every line of text a path from the font files in this package, and the
// alternative text per language. `CHART_IMAGE_OUT=<dir>` writes the images there, for a reviewer to
// look at.

import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { assert, describe, expect, it } from 'vitest';
import { frameSvg, mailSvg, type ChartTokens, type FrameFont } from '@mycel/chart';
import { checkChart, type ChartSpec } from '@mycel/chart/check';
import {
  FONT_KEYS,
  SHARE_CARD_HEIGHT,
  SHARE_CARD_WIDTH,
  THEME_PRESETS,
  chartImageColours,
  resolveTheme,
  type ChartImageDrawing,
} from '@mycel/core';
import { cardLetters } from './card-fonts.js';
import { chartImageSvg } from './chart-image.js';
import { createSharpProcessor } from './index.js';

const processor = createSharpProcessor();
const FORMATS = ['og', 'mail'] as const;
const colours = chartImageColours(resolveTheme({ version: 1 }));

/** The annotation's ring sits on the last period, at the edge. */
const line: ChartSpec = {
  type: 'line',
  id: 'l',
  title: 'Gasten per maand',
  source: 'Bron: eigen telling',
  table: {
    columns: ['Maand', 'Gasten'],
    rows: [
      ['2025-01', 12],
      ['2025-02', 18],
      ['2025-03', 15],
    ],
  },
  colours: { Gasten: 'series-1' },
  annotation: { series: 'Gasten', period: '2025-03', text: 'Verkiezingen' },
};

/** Long labels, and names no Latin subset covers. */
const ranking: ChartSpec = {
  type: 'ranking',
  id: 'r',
  title:
    'Wie er in het afgelopen seizoen het vaakst aan tafel zat bij de vijf grote praatprogramma’s van de publieke omroep, en namens welke partij?',
  source:
    'Bron: eigen telling van 1.284 uitzendingen, januari 2024 → december 2025, met dank aan alle vrijwilligers van de tafelmonitor',
  note: 'Alleen gasten die minstens 10% van de uitzendingen aanwezig waren (≥ 128 keer).',
  table: {
    columns: ['Naam', 'Partij', 'Optredens'],
    rows: [
      ['Dilan Yeşilgöz-Zegerius & collega’s', 'Volkspartij voor Vrijheid en Democratie', 91],
      ['Łukasz Dvořák-Šimečka', 'GroenLinks-Partij van de Arbeid', 70],
      ['Zoë Ångström <gast>', 'Volkspartij voor Vrijheid en Democratie', 44],
      ['Αθηνά Жукова', 'GroenLinks-Partij van de Arbeid', 12],
    ],
  },
  colours: {
    'Volkspartij voor Vrijheid en Democratie': 'series-1',
    'GroenLinks-Partij van de Arbeid': 'series-2',
  },
};

const EXAMPLES: Record<string, ChartSpec> = {
  line,
  ranking,
  bars: {
    type: 'bars',
    id: 's',
    title: 'Who gets a seat at the table?',
    source: 'Source: own count, 2025',
    table: {
      columns: ['Side', 'Appearances', 'Speaking time'],
      rows: [
        ['Right', 39, 48],
        ['Left', 41, 35],
        ['Centre', 20, 17],
      ],
    },
    colours: { Right: 'series-1', Left: 'series-2', Centre: 'rest' },
  },
  balance: {
    type: 'balance',
    id: 'b',
    title: 'Balans per programma',
    source: 'Bron: eigen telling',
    table: {
      columns: ['Programma', 'Links', 'Midden', 'Rechts'],
      rows: [
        ['Ochtend', 10, 5, 15],
        ['Kamer', 70, 20, 60],
      ],
    },
    colours: { Links: 'series-2', Midden: 'rest', Rechts: 'series-1' },
    reference: 'Kamer',
  },
  'key-figures': {
    type: 'key-figures',
    id: 'k',
    title: 'Het jaar in cijfers',
    source: 'Bron: jaarverslag',
    table: {
      columns: ['Wat', 'Getal'],
      rows: [
        ['Leden', 1284],
        ['Afdelingen', 12],
      ],
    },
    colours: {},
  },
  waffle: {
    type: 'waffle',
    id: 'w',
    title: 'Wie er aan tafel zat',
    source: 'Bron: eigen telling',
    table: {
      columns: ['Kant', 'Aantal'],
      rows: [
        ['Links', 30],
        ['Rechts', 70],
      ],
    },
    colours: { Links: 'series-2', Rechts: 'series-1' },
  },
};

const drawing = (spec: ChartSpec, more: Partial<ChartImageDrawing> = {}): ChartImageDrawing => ({
  spec,
  language: 'nl',
  format: 'og',
  headingFont: 'inter',
  bodyFont: 'inter',
  colours,
  logo: null,
  siteName: 'Tegenmacht',
  ...more,
});

async function draw(name: string, d: ChartImageDrawing) {
  const image = await processor.chartImage(d);
  const out = process.env.CHART_IMAGE_OUT;
  if (out) {
    await mkdir(out, { recursive: true });
    await writeFile(`${out}/${name}-${d.format}.png`, image.bytes);
  }
  return image;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Whether any pixel of the PNG has exactly this colour. */
async function has(png: Uint8Array, hex: string): Promise<boolean> {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  const [r, g, b] = rgb(hex);
  for (let i = 0; i < data.length; i += info.channels)
    if (data[i] === r && data[i + 1] === g && data[i + 2] === b) return true;
  return false;
}

describe('chart image', () => {
  it.each(FORMATS)(
    'is a PNG of the asked size without metadata, every type (%s)',
    async (format) => {
      for (const [name, spec] of Object.entries(EXAMPLES)) {
        expect(checkChart(spec), name).toEqual([]);
        const image = await draw(
          name,
          drawing(spec, { format, language: name === 'bars' ? 'en' : 'nl' })
        );
        const { width, height } = image;
        const meta = await sharp(image.bytes).metadata();
        expect(meta, name).toMatchObject({ format: 'png', width, height });
        expect(width, name).toBe(SHARE_CARD_WIDTH);
        if (format === 'og') expect(height, name).toBe(SHARE_CARD_HEIGHT);
        expect(meta.exif).toBeUndefined();
      }
    }
  );

  it('takes the light colours of the site: page, text and series', async () => {
    for (const [id, { palettes }] of Object.entries(THEME_PRESETS)) {
      const site = chartImageColours({ palettes });
      const { bytes } = await draw(`palette-${id}`, drawing(line, { colours: site }));
      const corner = await sharp(bytes)
        .extract({ left: 2, top: 2, width: 1, height: 1 })
        .raw()
        .toBuffer();
      expect([...corner.subarray(0, 3)], id).toEqual(rgb(palettes.light.body.background));
      for (const hex of [site.ink, site.slots.series1])
        expect(await has(bytes, hex), id).toBe(true);
    }
  });

  it('keeps the ring on the last period whole, inside the frame', async () => {
    const ringEdge = (svg: string) => {
      const ring =
        /<circle cx="([^"]+)" cy="[^"]+" r="([^"]+)" fill="none"[^>]* stroke-width="([^"]+)"/.exec(
          svg
        );
      assert(ring, 'the ring is there');
      const [cx, r, stroke] = ring.slice(1).map(Number) as [number, number, number];
      return cx + r + stroke / 2;
    };
    const og = await chartImageSvg(drawing(line));
    const group = /<g transform="translate\((\S+) (\S+)\) scale\((\S+)\)">/.exec(og);
    assert(group, 'the drawing is there');
    const [left, , scale] = group.slice(1).map(Number) as [number, number, number];
    // The drawing spans the frame between two equal margins.
    expect(left + ringEdge(og) * scale).toBeLessThanOrEqual(SHARE_CARD_WIDTH - left);
    const mail = await chartImageSvg(drawing(line, { format: 'mail' }));
    expect(ringEdge(mail)).toBeLessThanOrEqual(viewBox(mail).right);
  });
});

/** The box an SVG shows, in its own units. */
function viewBox(svg: string) {
  const found = /viewBox="(\S+) (\S+) (\S+) (\S+)"/.exec(svg);
  assert(found, 'the drawing has a viewBox');
  const [left, top, width, height] = found.slice(1).map(Number) as [number, number, number, number];
  return { left, top, width, right: left + width, bottom: top + height };
}

interface Line {
  text: string;
  size: number;
  left: number;
  right: number;
  baseline: number;
  /** Its first outline, which the drawing holds unless the core only measured the line. */
  start: string;
}

/** The font, noting where each line of text is set and how large: a path no longer says. */
function noting(font: FrameFont, lines: Line[]): FrameFont {
  return {
    unitsPerEm: font.unitsPerEm,
    glyphsForString: (text) => {
      let line: Line | undefined;
      return font.glyphsForString(text).map((glyph) => ({
        ...glyph,
        id: glyph.id,
        advanceWidth: glyph.advanceWidth,
        path: {
          transform: (a, b, c, d, e, f) => {
            const path = glyph.path.transform(a, b, c, d, e, f);
            if (!line) {
              const size = a * font.unitsPerEm;
              line = { text, size, left: e, right: e, baseline: f, start: path.toSVG() };
              lines.push(line);
            }
            line.right = e + glyph.advanceWidth * a;
            return path;
          },
        },
      }));
    },
  };
}

/** Only sizes and places count in these tests; `chartImageSvg` sets the site's colours. */
const TOKENS: ChartTokens = {
  scheme: 'light',
  surface: '#ffffff',
  ink: '#111111',
  muted: '#555555',
  line: '#999999',
  grid: '#dddddd',
  slots: {
    'series-1': '#3e6fef',
    'series-2': '#e0532f',
    'series-3': '#2a9d6f',
    rest: '#8a8a8a',
    accent: '#c02070',
  },
  headingFont: 'sans-serif',
  textFont: 'sans-serif',
  headingWeight: 400,
  dataRadius: 2,
  surfaceRadius: 6,
  headingCharWidth: 0.64,
  textCharWidth: 0.58,
};

describe('in a mail', () => {
  const VVD = 'Volkspartij voor Vrijheid en Democratie';
  const GLP = 'GroenLinks-Partij van de Arbeid';
  const BOTH = { [VVD]: 'series-1', [GLP]: 'series-2' } as const;
  const base = { title: 'Lange namen', source: 'Bron: eigen telling' };

  /** The names Dutch charts really carry, for every type. */
  const LONG: ChartSpec[] = [
    {
      ...base,
      type: 'key-figures',
      id: 'k',
      table: {
        columns: ['Wat', 'Aantal'],
        rows: [
          ['Uitzendingen met minstens één politicus aan tafel', 1284567],
          ['Vrijwilligersorganisaties in Zuidoost-Drenthe', 3912],
          ['Uren spreektijd voor volksvertegenwoordigers', 2105.5],
          ['Gemeenteraadsverkiezingen', 88000000],
        ],
      },
      colours: {},
    },
    {
      ...base,
      type: 'bars',
      id: 's',
      table: {
        columns: ['Partij', 'Spreektijd in uren', 'Zetels in de Kamer'],
        rows: [
          [`${GLP} en Partij voor de Dieren`, 100, 1],
          [VVD, 441, 38],
        ],
      },
      colours: { [`${GLP} en Partij voor de Dieren`]: 'series-2', [VVD]: 'series-1' },
    },
    {
      ...base,
      type: 'bars',
      id: 's2',
      table: {
        columns: ['Partij', 'Spreektijd in de uitzendingen', 'Zetels in de Kamer'],
        rows: [
          [GLP, 100, 25],
          [VVD, 441, 38],
        ],
      },
      colours: BOTH,
    },
    {
      ...base,
      type: 'balance',
      id: 'b',
      table: {
        columns: [
          'Programma',
          'Oppositiepartijen',
          'Onafhankelijke deskundigen',
          'Coalitiepartijen',
          'Niet vastgesteld',
        ],
        rows: [
          ['Zondagochtendgesprek met volksvertegenwoordigers', 210, 140, 330, 40],
          ['Avondtafel', 1, 0, 900, 12],
          ['Tweede Kamer der Staten-Generaal', 52, 38, 60, 0],
        ],
      },
      colours: {
        Oppositiepartijen: 'series-1',
        'Onafhankelijke deskundigen': 'rest',
        Coalitiepartijen: 'series-2',
      },
      reference: 'Tweede Kamer der Staten-Generaal',
    },
    {
      ...base,
      type: 'line',
      id: 'l',
      table: {
        columns: ['Maand', VVD, GLP],
        rows: Array.from({ length: 18 }, (_, i) => [
          `${2024 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`,
          1200000 + i * 50000,
          900000 + (i % 5) * 90000,
        ]),
      },
      colours: BOTH,
      annotation: {
        series: GLP,
        period: '2025-06',
        text: 'Tweede Kamerverkiezingen na de val van het kabinet in het voorjaar',
      },
    },
    {
      ...base,
      type: 'ranking',
      id: 'r',
      table: {
        columns: ['Naam', 'Partij', 'Optredens'],
        rows: Array.from({ length: 12 }, (_, i) => [
          `${i % 2 ? 'Dilan Yeşilgöz-Zegerius' : 'Vereniging van Nederlandse Gemeenten'} ${i + 1}`,
          i % 2 ? VVD : GLP,
          1200 - i * 90,
        ]),
      },
      colours: BOTH,
      show: 10,
    },
    {
      ...base,
      type: 'waffle',
      id: 'w',
      table: {
        columns: ['Partij', 'Gasten'],
        rows: [
          [VVD, 31],
          [GLP, 48],
        ],
      },
      colours: BOTH,
    },
  ];

  it('stays readable: 12 px letters at 552 px, 9 px at 326, no name cut off or overlapped', async () => {
    for (const font of FONT_KEYS)
      for (const spec of [...Object.values(EXAMPLES), ...LONG]) {
        const seen: Line[] = [];
        const letters = noting(cardLetters(font), seen);
        const svg = mailSvg(spec, {
          tokens: TOKENS,
          language: 'nl',
          fonts: { heading: letters, text: letters, strong: letters },
        });
        const { left, top, width, right, bottom } = viewBox(svg);
        const lines = seen.filter((l) => svg.includes(`d="${l.start}`));
        const what = `${font} ${spec.type} ${spec.title}`;
        expect(lines.length, what).toBeGreaterThan(2);
        const smallest = Math.min(...lines.map((l) => l.size));
        expect((smallest * 552) / width, what).toBeGreaterThanOrEqual(12);
        expect((smallest * 326) / width, what).toBeGreaterThanOrEqual(9);
        for (const l of lines) {
          expect(l.text, what).not.toContain('…');
          expect(l.left, `${what}: ${l.text}`).toBeGreaterThanOrEqual(left);
          expect(l.right, `${what}: ${l.text}`).toBeLessThanOrEqual(right);
          expect(l.baseline - l.size * 0.75, `${what}: ${l.text}`).toBeGreaterThanOrEqual(top);
          expect(l.baseline + l.size * 0.25, `${what}: ${l.text}`).toBeLessThanOrEqual(bottom);
        }
        if (spec.type === 'bars') {
          // The names of the two measures stand left of the bars, or above them where they are
          // long; a bar would cover them. A bar has a rounded end, the legend's sample does not.
          const bars = [...svg.matchAll(/d="M(\S+) (\S+)H(\S+)A.*?V(\S+)A/g)].map((m) => {
            const [left, top, right, bottom] = m.slice(1).map(Number);
            return { left: left!, top: top!, right: right!, bottom: bottom! };
          });
          expect(bars.length, what).toBeGreaterThanOrEqual(spec.table.rows.length);
          const names = lines.filter((l) => spec.table.columns.slice(1).includes(l.text));
          expect(names.length, what).toBeGreaterThan(0);
          for (const l of names)
            for (const bar of bars)
              expect(
                l.right < bar.left ||
                  l.left > bar.right ||
                  l.baseline + l.size * 0.25 <= bar.top ||
                  l.baseline - l.size * 0.75 >= bar.bottom,
                `${what}: ${l.text}`
              ).toBe(true);
        }
        const overlaps = lines.flatMap((a, i) =>
          lines
            .slice(i + 1)
            .filter(
              (b) =>
                a.left < b.right &&
                b.left < a.right &&
                a.baseline - a.size * 0.75 < b.baseline &&
                b.baseline - b.size * 0.75 < a.baseline
            )
            .map((b) => `${a.text} × ${b.text}`)
        );
        expect(overlaps, what).toEqual([]);
      }
  });

  it('draws a chart of hundreds of rows with fewer pixels, not with smaller letters', async () => {
    const rows = Array.from({ length: 200 }, (_, i) => [`Rij ${i + 1}`, 1 + i, 2, 3]);
    const spec: ChartSpec = {
      ...base,
      type: 'balance',
      id: 'b',
      table: { columns: ['Rij', 'Links', 'Midden', 'Rechts'], rows },
      colours: { Links: 'series-1', Midden: 'rest', Rechts: 'series-2' },
    };
    const d = drawing(spec, { format: 'mail' });
    const { width, height } = await processor.chartImage(d);
    const unscaled = viewBox(await chartImageSvg(d));
    expect(width).toBe(unscaled.width);
    expect(height).toBeGreaterThan(6000);
    // The largest image the suite renders, over 6000 pixels high.
  }, 15_000);
});

describe('in a link preview', () => {
  /**
   * Names about as long as fit beside their bar, where the height jumps between two scales. Under a
   * title of one line: each line more takes height, and the letters shrink with what is left.
   */
  const names = (rows: number): ChartSpec => ({
    type: 'ranking',
    id: 'r',
    title: 'Lange namen',
    source: 'Bron: eigen telling',
    table: {
      columns: ['Naam', 'Partij', 'Optredens'],
      rows: Array.from({ length: rows }, (_, i) => [
        `Stichting Nieuwe Makers van Rotterdam-Zuid ${i + 1}`,
        i % 2 ? 'Oppositie' : 'Coalitie',
        1200 - i * 90,
      ]),
    },
    colours: { Coalitie: 'series-1', Oppositie: 'series-2' },
    show: 10,
  });

  it.each([8, 10])('sets a ranking of %i long names in letters of 16 px or more', (rows) => {
    for (const font of FONT_KEYS) {
      const seen: Line[] = [];
      const letters = noting(cardLetters(font), seen);
      const spec = names(rows);
      expect(checkChart(spec)).toEqual([]);
      const svg = frameSvg(spec, {
        tokens: TOKENS,
        language: 'nl',
        fonts: { heading: letters, text: letters, strong: letters },
        wordmark: 'Tegenmacht',
      });
      // The drawing is the last thing in the frame, scaled; the title and the foot are not.
      const [frame, scale, chart] = svg.split(/<g transform="translate\([^)]*\) scale\((\S+)\)">/);
      assert(frame && scale && chart, 'the drawing is there');
      const lines = seen.filter((l) => chart.includes(`d="${l.start}`));
      for (const row of spec.table.rows)
        expect(lines.map((l) => l.text).join(' '), font).toContain(row[0]);
      const smallest = Math.min(...lines.map((l) => l.size * Number(scale)));
      expect(smallest, font).toBeGreaterThanOrEqual(16);
    }
  });
});

describe('letters', () => {
  it('draws every line as a path, in every font, with names outside the Latin subset', async () => {
    for (const font of FONT_KEYS)
      for (const format of FORMATS)
        for (const [name, spec] of Object.entries(EXAMPLES)) {
          const svg = await chartImageSvg(
            drawing(spec, { format, headingFont: font, bodyFont: font })
          );
          expect(svg, `${font} ${name}`).not.toContain('<text');
          expect(svg, `${font} ${name}`).not.toMatch(/(?:href|url\()\s*=?\s*["']?(?:https?:|\/)/);
        }
  });

  it('uses the heading font for the title and the body font for the rest', async () => {
    const svg = (headingFont: 'inter' | 'zilla-slab', bodyFont: 'inter' | 'zilla-slab') =>
      chartImageSvg(drawing(line, { headingFont, bodyFont }));
    const all = await Promise.all([
      svg('inter', 'inter'),
      svg('zilla-slab', 'inter'),
      svg('inter', 'zilla-slab'),
    ]);
    expect(new Set(all).size).toBe(3);
  });

  it('takes a missing character from the fallback at the size of the font it stands in', () => {
    const inter = cardLetters('inter');
    const poppins = cardLetters('poppins');
    const width = (font: typeof inter, text: string) =>
      font.glyphsForString(text).reduce((sum, g) => sum + g.advanceWidth, 0) / font.unitsPerEm;
    // Poppins counts 1000 units to the em and the fallback 2048.
    expect(width(poppins, 'ş')).toBeCloseTo(width(inter, 'ş'), 5);
    expect(width(poppins, 'ş')).toBeGreaterThan(0.3);
  });

  it('composes accents, drops invisible characters and boxes what no font has', () => {
    const font = cardLetters('rubik');
    const ids = (text: string) => font.glyphsForString(text).map((g) => g.id);
    expect(ids('e\u0301')).toEqual(ids('é'));
    expect(ids('a\u00ad\u200bb')).toEqual(ids('ab'));
    const [box] = font.glyphsForString('漢');
    expect(box!.id).not.toBe(0);
    expect(box!.path.transform(1, 0, 0, 1, 0, 0).toSVG()).not.toBe('');
  });
});

describe('alternative text and mark', () => {
  it('gives title, summary and source in the drawing’s language', async () => {
    const nl = await processor.chartImage(drawing(line));
    const en = await processor.chartImage(
      drawing(
        { ...line, title: 'Guests per month', source: 'Source: own count' },
        { language: 'en' }
      )
    );
    expect(nl.alt).toMatch(/^Gasten per maand\. .+\. Bron: eigen telling$/);
    expect(en.alt).toMatch(/^Guests per month\. .+\. Source: own count$/);
    // The sentence between them follows the language too.
    const middle = (alt: string) => alt.split('. ')[1];
    expect(middle(nl.alt)).toContain('maart 2025');
    expect(middle(en.alt)).toContain('March 2025');
  });

  it('puts the logo at the bottom right, else the site’s name, else nothing', async () => {
    const logo = await sharp({
      create: { width: 200, height: 80, channels: 4, background: '#ff0000' },
    })
      .webp({ lossless: true })
      .toBuffer();
    const on = (background: string) =>
      draw(
        `logo-${background.slice(1)}`,
        drawing(line, { logo: { bytes: new Uint8Array(logo), background } })
      );
    const marked = await on(colours.surface);
    expect(await has(marked.bytes, '#ff0000')).toBe(true);
    // On a plate of the header's colour only where that is not the page's.
    expect(await has(marked.bytes, '#123456')).toBe(false);
    const plated = await on('#123456');
    expect(await has(plated.bytes, '#ff0000')).toBe(true);
    expect(await has(plated.bytes, '#123456')).toBe(true);
    const [named, bare] = await Promise.all([
      chartImageSvg(drawing(line)),
      chartImageSvg(drawing(line, { siteName: null })),
    ]);
    expect(named.length).toBeGreaterThan(bare.length);
  });

  it('refuses a chart the check refuses', async () => {
    const broken = { ...line, table: { ...line.table, rows: [['2025-01', 'veel']] } };
    await expect(processor.chartImage(drawing(broken))).rejects.toThrow();
  });
});
