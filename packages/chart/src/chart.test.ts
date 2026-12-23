import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assert, describe, expect, it } from 'vitest';
import {
  CHART_SHAPES,
  CHART_TYPES,
  cellText,
  chartLanguage,
  checkChart,
  seriesOf,
  toKern,
  type ChartSpec,
} from './check.js';
import { svg } from './datavis/kern/grafiek.js';
import { celTekst } from './datavis/kern/html.js';
import { altTekst } from './datavis/kern/kader.js';
import {
  altText,
  chartSvg,
  colourCss,
  figureHtml,
  frameSvg,
  mailSvg,
  safeId,
  summary,
  tableHtml,
  type ChartTokens,
  type FrameFont,
} from './index.js';

const SRC = dirname(fileURLToPath(import.meta.url));

const tokens: ChartTokens = {
  scheme: 'light',
  surface: '#ffffff',
  ink: '#1a1a1a',
  muted: '#5c5c5c',
  line: '#c9c9c9',
  grid: '#ececec',
  slots: {
    'series-1': '#3e6fef',
    'series-2': '#d9480f',
    'series-3': '#2b8a3e',
    rest: '#8c8c8c',
    accent: '#7048e8',
  },
  headingFont: 'Inter, sans-serif',
  textFont: 'Inter, sans-serif',
  headingWeight: 700,
  dataRadius: 2,
  surfaceRadius: 8,
  headingCharWidth: 0.62,
  textCharWidth: 0.56,
};

/** The sentence of the demo research, as a chart: share of appearances and of speaking time. */
const bars: ChartSpec = {
  type: 'bars',
  id: 'seat-at-the-table',
  title: 'Wie krijgt een stoel aan tafel?',
  source: 'Bron: eigen telling, 2025',
  table: {
    columns: ['Kant', 'Optredens', 'Spreektijd'],
    rows: [
      ['Rechts', 39, 48],
      ['Links', 41, 35],
      ['Midden', 20, 17],
    ],
  },
  colours: { Rechts: 'series-1', Links: 'series-2', Midden: 'rest' },
};

/** One valid example per type, small enough to read. */
const EXAMPLES: Record<(typeof CHART_TYPES)[number], ChartSpec> = {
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
  bars,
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
  line: {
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
    annotation: { series: 'Gasten', period: '2025-02', text: 'Verkiezingen' },
  },
  ranking: {
    type: 'ranking',
    id: 'r',
    title: 'Vaakst te gast',
    source: 'Bron: eigen telling',
    table: {
      columns: ['Naam', 'Partij', 'Optredens'],
      rows: [
        ['A', 'Rechts', 9],
        ['B', 'Links', 7],
        ['C', 'Rechts', 4],
      ],
    },
    colours: { Rechts: 'series-1', Links: 'series-2' },
    show: 2,
  },
  waffle: {
    type: 'waffle',
    id: 'w',
    title: 'Wie er aan tafel zat',
    source: 'Bron: eigen telling',
    table: {
      columns: ['Kant', 'Aantal'],
      rows: [
        ['Rechts', 39],
        ['Links', 61],
      ],
    },
    colours: { Rechts: 'series-1', Links: 'series-2' },
  },
};

describe('checkChart', () => {
  it.each(CHART_TYPES)('accepts the example of %s', (type) => {
    expect(checkChart(EXAMPLES[type])).toEqual([]);
  });

  it('reports each cell that does not fit, with row and column from 0 and an English code', () => {
    const issues = checkChart({
      ...bars,
      table: {
        ...bars.table,
        rows: [
          ['Rechts', 39, 48],
          ['Links', 'veel', 35],
          ['', 20, 17],
        ],
      },
    });
    expect(issues.map(({ sentence: _, ...i }) => i)).toEqual([
      { code: 'not-a-number', row: 1, column: 1, value: 'veel' },
      { code: 'empty', row: 2, column: 0 },
    ]);
  });

  it('reports a column count the type does not take, and only that', () => {
    const [issue, ...rest] = checkChart({
      ...bars,
      table: { columns: ['Kant'], rows: [['Rechts'], ['Links']] },
    });
    expect(rest).toEqual([]);
    expect(issue).toMatchObject({ code: 'columns', count: 1, min: 2, max: 3 });
  });

  it('reports a series without a colour slot once, where it first appears', () => {
    const issues = checkChart({ ...bars, colours: { Rechts: 'series-1', Links: 'series-2' } });
    expect(issues).toMatchObject([{ code: 'no-colour', value: 'Midden', row: 2 }]);
  });

  it('reports a reference row and an annotation that are not in the table', () => {
    expect(checkChart({ ...EXAMPLES.balance, reference: 'Senaat' })).toMatchObject([
      { code: 'reference', value: 'Senaat' },
    ]);
    const annotation = { series: 'Gasten', period: '2026-01', text: 'x' };
    expect(checkChart({ ...EXAMPLES.line, annotation })).toMatchObject([{ code: 'annotation' }]);
  });

  it('refuses a type it does not draw as one issue', () => {
    expect(checkChart({ ...bars, type: 'pie' as 'bars' })).toMatchObject([
      { code: 'type', value: 'pie' },
    ]);
  });
});

describe('shapes and series', () => {
  it('describes what each type takes', () => {
    expect(CHART_SHAPES['key-figures']).toEqual({
      columns: [2, 2],
      rows: [2, 4],
      kinds: ['text', 'number'],
      series: null,
    });
    expect(CHART_SHAPES.balance.series).toEqual({ headings: [1, 3] });
  });

  it('lists the names that need a slot, in the order they first appear', () => {
    expect(seriesOf('bars', bars.table)).toEqual(['Rechts', 'Links', 'Midden']);
    expect(seriesOf('ranking', EXAMPLES.ranking.table)).toEqual(['Rechts', 'Links']);
    expect(seriesOf('balance', EXAMPLES.balance.table)).toEqual(['Links', 'Midden', 'Rechts']);
    expect(seriesOf('line', EXAMPLES.line.table)).toEqual(['Gasten']);
    expect(seriesOf('key-figures', EXAMPLES['key-figures'].table)).toEqual([]);
  });
});

describe('figureHtml', () => {
  it.each(CHART_TYPES)('draws %s as a figure without script or style attribute', (type) => {
    const html = figureHtml(EXAMPLES[type], { tokens, colourClasses: true });
    expect(html).toMatch(/^<figure class="grafiek kern-figuur" aria-labelledby="/);
    expect(html.match(/<svg /g)).toHaveLength(2);
    expect(html).toContain('<details class="cijfers">');
    expect(html).not.toMatch(/\sstyle=|<script/);
    expect(html).not.toContain('data-huisstijl');
  });

  it('puts a class by role beside every colour, and the hex as the fallback', () => {
    const html = figureHtml(bars, { tokens, colourClasses: true });
    expect(html).toContain('fill="#3e6fef" class="kern-vul-r1"');
    expect(figureHtml(bars, { tokens })).not.toContain('kern-vul-');
  });

  it('words numbers and fixed phrases in the language asked for', () => {
    const nl = tableHtml(EXAMPLES['key-figures'], { language: 'nl' });
    const en = tableHtml(EXAMPLES['key-figures'], { language: 'en' });
    expect(nl).toContain('>1.284<');
    expect(en).toContain('>1,284<');
    expect(nl).toContain('<summary>Cijfers als tabel</summary>');
    expect(en).toContain('<summary>Data as a table</summary>');
    expect(summary(bars, 'nl')).toContain('Rechts: optredens 39%, spreektijd 48%');
  });

  it('refuses tokens with a colour that is not #rrggbb, naming the token', () => {
    const wrong = { ...tokens, slots: { ...tokens.slots, 'series-2': 'red' } };
    expect(() => chartSvg(bars, { tokens: wrong })).toThrow(/kleuren\.r2/);
  });

  it('refuses to draw a chart that does not pass the check', () => {
    expect(() => figureHtml({ ...bars, colours: {} }, { tokens })).toThrow();
  });

  it('escapes hostile text everywhere, the id included', () => {
    const evil = '"><script>alert(1)</script><x y="';
    const hostile: ChartSpec = {
      ...bars,
      id: evil,
      title: evil,
      source: evil,
      note: evil,
      table: {
        columns: [evil, `${evil}1`, `${evil}2`],
        rows: bars.table.rows.map((r, i) => [`${evil}${i}`, ...r.slice(1)]),
      },
      colours: Object.fromEntries(bars.table.rows.map((_, i) => [`${evil}${i}`, 'series-1'])),
    };
    expect(checkChart(hostile)).toEqual([]);
    for (const html of [
      figureHtml(hostile, { tokens, colourClasses: true }),
      figureHtml(hostile, { tokens, id: evil }),
      chartSvg(hostile, { tokens }),
    ]) {
      expect(html).not.toContain('<script');
      expect(html).not.toContain('<x ');
      // Every id and every reference to one is the safe form.
      for (const [, value] of html.matchAll(/(?:\sid|aria-labelledby)="([^"]*)"/g))
        expect(value).toMatch(/^[a-z0-9 -]+$/);
    }
    expect(safeId(evil)).toBe('script-alert-1-script-x-y');
    expect(safeId('***')).toBe('chart');
  });
});

describe('line annotation in a standalone SVG', () => {
  it.each([300, 560])('keeps the final point’s entire ring inside a %i px viewBox', (width) => {
    const chart = toKern({
      ...EXAMPLES.line,
      annotation: { series: 'Gasten', period: '2025-03', text: 'Verkiezingen' },
    });
    assert(chart.type === 'lijn');

    const drawing = svg(chart, { huisstijl: 'tegenmacht', doel: 'png', breedte: width, marge: 0 });
    const viewBox = /viewBox="([^" ]+) ([^" ]+) ([^" ]+) ([^" ]+)"/.exec(drawing);
    const ring =
      /<circle cx="([^"]+)" cy="([^"]+)" r="([^"]+)" fill="none"[^>]* stroke-width="([^"]+)"/.exec(
        drawing
      );
    assert(viewBox, 'SVG has a viewBox');
    assert(ring, 'the annotation ring is drawn');

    const [left, top, viewWidth, viewHeight] = viewBox.slice(1).map(Number) as [
      number,
      number,
      number,
      number,
    ];
    const [cx, cy, radius, strokeWidth] = ring.slice(1).map(Number) as [
      number,
      number,
      number,
      number,
    ];
    const outerRadius = radius + strokeWidth / 2;
    expect(cx + outerRadius).toBeLessThanOrEqual(left + viewWidth);
    expect(cx - outerRadius).toBeGreaterThanOrEqual(left);
    expect(cy + outerRadius).toBeLessThanOrEqual(top + viewHeight);
    expect(cy - outerRadius).toBeGreaterThanOrEqual(top);
  });
});

describe('the still frame', () => {
  /** Every character a square of one em: enough to see that text becomes paths. */
  const font: FrameFont = {
    unitsPerEm: 1000,
    glyphsForString: (text) =>
      [...text].map(() => ({
        id: 1,
        advanceWidth: 500,
        path: { transform: () => ({ toSVG: () => 'M0 0H9V9Z' }) },
      })),
  };
  const fonts = { heading: font, text: font, strong: font };

  it('draws every type at its size, all text as paths', () => {
    for (const spec of Object.values(EXAMPLES)) {
      const svg = frameSvg(spec, { tokens, fonts, wordmark: 'Demo' });
      expect(svg, spec.type).toContain('viewBox="0 0 1200 630"');
      expect(svg, spec.type).not.toContain('<text');
      expect(svg, spec.type).toContain(`fill="${tokens.surface}"`);
    }
  });

  it('draws every type for a mail, all text as paths, on the page’s colour', () => {
    for (const spec of Object.values(EXAMPLES)) {
      const svg = mailSvg(spec, { tokens, fonts });
      expect(svg, spec.type).not.toContain('<text');
      expect(svg, spec.type).toContain(`fill="${tokens.surface}"`);
    }
  });

  it('words the alternative text as the copy does, without a full stop after a question', () => {
    for (const language of ['nl', 'en'] as const) {
      const kern = toKern(EXAMPLES.line);
      assert(kern.type === 'lijn');
      expect(altText(EXAMPLES.line, language)).toBe(altTekst(kern, language));
      expect(altText(bars, language)).toBe(
        `${bars.title} ${summary(bars, language)}. ${bars.source}`
      );
    }
  });
});

describe('cellText', () => {
  it('words a cell as the table under the chart does, in both languages', () => {
    const cells = [1284, 2105.5, 0.25, -3, 'Links', '2026-11', '2026-11-04', '2026'];
    for (const language of ['nl', 'en'] as const)
      for (const cell of cells)
        expect(cellText(cell, language), `${language} ${cell}`).toBe(celTekst(cell, language));
    expect(cellText(1284, 'nl')).toBe('1.284');
    expect(cellText(1284, 'en')).toBe('1,284');
  });

  it('reads every locale but Dutch as English', () => {
    expect(['nl', 'nl-BE', 'en', 'de', 'fy'].map(chartLanguage)).toEqual([
      'nl',
      'nl',
      'en',
      'en',
      'en',
    ]);
  });
});

describe('colourCss', () => {
  it('ties every role class to a variable, with the tokens as fallback', () => {
    const css = colourCss({ fallback: tokens });
    expect(css).toContain('.kern-vul-r1 { fill: var(--chart-series-1, #3e6fef); }');
    expect(css).toContain('.kern-rand-lijn { stroke: var(--chart-line, #c9c9c9); }');
    expect(colourCss({ variable: (role) => `--x-${role}` })).toContain('var(--x-surface)');
  });
});

/** The runtime imports of a file: relative `import`/`export … from`, not `import type`. */
function runtimeImports(file: string): string[] {
  const text = readFileSync(file, 'utf8');
  const specs = [...text.matchAll(/^(?:import|export)\s+(?!type\b)[^;]*?from\s+'([^']+)'/gms)];
  return specs.map((m) => m[1]!);
}

function closure(entry: string): string[] {
  const seen = new Set<string>();
  const visit = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const spec of runtimeImports(file))
      if (spec.startsWith('.')) visit(resolve(dirname(file), spec.replace(/\.js$/, '.ts')));
  };
  visit(entry);
  return [...seen].map((f) => relative(SRC, f)).sort();
}

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory()
      ? sources(join(dir, e.name))
      : e.name.endsWith('.ts') && !e.name.endsWith('.test.ts')
        ? [join(dir, e.name)]
        : []
  );

describe('purity', () => {
  it('the check entry reaches the model, the rules and the words, never the drawing', () => {
    expect(closure(join(SRC, 'check.ts'))).toEqual([
      'check.ts',
      'datavis/model.ts',
      'datavis/rekenen.ts',
      'datavis/taal.ts',
      'datavis/teken.ts',
    ]);
  });

  it('no source imports anything but its own files: no Node, no DOM, no package', () => {
    for (const file of sources(SRC))
      for (const spec of runtimeImports(file))
        expect(spec.startsWith('.'), `${relative(SRC, file)}: ${spec}`).toBe(true);
  });
});
