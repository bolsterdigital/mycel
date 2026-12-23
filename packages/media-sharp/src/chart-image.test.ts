// The chart image against the real chart core, fontkitten and sharp: a PNG of the asked size in the
// site's light colours, every line of text a path from the font files in this package, and the
// alternative text per language. `CHART_IMAGE_OUT=<dir>` writes the images there, for a reviewer to
// look at.

import { mkdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
import { assert, describe, expect, it } from 'vitest';
import { checkChart, type ChartSpec } from '@mycel/chart/check';
import {
  CHART_IMAGE_SIZES,
  FONT_KEYS,
  THEME_PRESETS,
  chartImageColours,
  resolveTheme,
  type ChartImageDrawing,
  type ChartImageFormat,
} from '@mycel/core';
import { cardLetters } from './card-fonts.js';
import { chartImageSvg } from './chart-image.js';
import { createSharpProcessor } from './index.js';

const processor = createSharpProcessor();
const FORMATS = Object.keys(CHART_IMAGE_SIZES) as ChartImageFormat[];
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
        const meta = await sharp(image.bytes).metadata();
        expect(meta, name).toMatchObject({ format: 'png', ...CHART_IMAGE_SIZES[format] });
        expect({ width: image.width, height: image.height }).toEqual(CHART_IMAGE_SIZES[format]);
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
    for (const format of FORMATS) {
      const svg = await chartImageSvg(drawing(line, { format }));
      const group = /<g transform="translate\((\S+) (\S+)\) scale\((\S+)\)">/.exec(svg);
      const ring =
        /<circle cx="([^"]+)" cy="[^"]+" r="([^"]+)" fill="none"[^>]* stroke-width="([^"]+)"/.exec(
          svg
        );
      assert(group && ring, 'the drawing and its ring are there');
      const [left, , scale] = group.slice(1).map(Number) as [number, number, number];
      const [cx, r, stroke] = ring.slice(1).map(Number) as [number, number, number];
      // The drawing spans the frame between two equal margins.
      expect(left + (cx + r + stroke / 2) * scale, format).toBeLessThanOrEqual(
        CHART_IMAGE_SIZES[format].width - left
      );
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
