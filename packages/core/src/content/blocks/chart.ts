// The chart block (MY-324, ADR 004 rule 5): a type, a small table, a title and a source, drawn by
// the chart core in `@mycel/chart` (ADR 001, amendment of 2026-12-10). No free chart builder: each
// type reads its table one fixed way (`CHART_SHAPES`), and the table always stands under the chart.
//
// The table is data and holds its numbers once: a cell is a number, or a label per locale, and a
// column heading is a label per locale. Series, the reference row and the annotation point by
// index, never by name, so a translation cannot break what they point at. A series gets a colour
// slot of the site's palette, never a colour; a series without a stored slot takes the default
// (series 1 to 3, then grey), so a fresh table draws before anyone picks a colour.
//
// The schema checks the chart with the core's `checkChart` once per locale the block carries, so
// the API, MCP, the admin and an import refuse the same table for the same reason. A label a
// locale lacks is a missing translation (readiness), not a refusal: the check then reads the
// label of another locale. Rejected: names as references (a translated series name would lose
// its colour) and one table per locale (the numbers would drift apart between languages).

import { z } from 'zod';
import {
  CHART_SHAPES,
  CHART_SLOTS,
  CHART_TYPES,
  checkChart,
  seriesOf,
  type ChartIssue,
  type ChartSlot,
  type ChartSpec,
  type ChartType,
} from '@mycel/chart/check';
import { Locale, localized, pickAny } from '../../i18n/locale.js';
import type { BlockDefinition, BlockField, LocalField } from '../block-types.js';

export { CHART_SHAPES, CHART_SLOTS, CHART_TYPES, seriesOf, type ChartSlot, type ChartType };

/** Generous bounds: the chart check names what a type accepts, these only stop abuse. */
export const CHART_MAX_COLUMNS = 12;
export const CHART_MAX_ROWS = 200;

/** A column heading or a text cell: one label per locale. Emptiness is the chart check's call. */
const Label = z.record(Locale, z.string().max(200));
/** A cell: a number (the same in every locale), or a label. */
const Cell = z.union([z.number(), Label]);

export type ChartLabel = z.infer<typeof Label>;
export type ChartCell = z.infer<typeof Cell>;

const ChartTable = z
  .object({
    columns: z.array(Label).max(CHART_MAX_COLUMNS),
    rows: z.array(z.array(Cell).max(CHART_MAX_COLUMNS)).max(CHART_MAX_ROWS),
  })
  .strict();
export type ChartTableProps = z.infer<typeof ChartTable>;

const RowIndex = z.number().int().min(0).max(CHART_MAX_ROWS);

const shape = z
  .object({
    chart: z.enum(CHART_TYPES),
    title: localized(z.string().min(1).max(200)),
    source: localized(z.string().min(1).max(300)),
    note: localized(z.string().min(1).max(500)).optional(),
    table: ChartTable,
    /** A slot per series, in the order of `seriesOf`; a series past the list takes the default. */
    colours: z.array(z.enum(CHART_SLOTS)).max(CHART_MAX_ROWS).optional(),
    /** `ranking`: how many places the drawing shows; the table shows all. */
    show: z.number().int().min(1).max(CHART_MAX_ROWS).optional(),
    /** `balance`: the row drawn hatched below the others. */
    reference: RowIndex.optional(),
    /** `line`: each period's share instead of the count. */
    share: z.boolean().default(false),
    /** `line`: one point with a short text always in view; series is a column, period a row. */
    annotation: z
      .object({
        series: z.number().int().min(1).max(CHART_MAX_COLUMNS),
        period: RowIndex,
        text: localized(z.string().min(1).max(200)),
      })
      .strict()
      .optional(),
  })
  .strict();
export type ChartProps = z.output<typeof shape>;
const props = shape.superRefine(chartRule);

/** The default slot of the series at `index`: series 1 to 3, then grey. */
export const defaultSlot = (index: number): ChartSlot =>
  index < 3 ? (`series-${index + 1}` as ChartSlot) : 'rest';

/** A label in `locale`, else in any locale the block has, else empty. */
const labelIn = (label: ChartLabel | undefined, locale: string): string =>
  (label && pickAny(label, locale)) ?? '';

const cellIn = (cell: ChartCell | undefined, locale: string): string | number =>
  typeof cell === 'number' ? cell : labelIn(cell, locale);

/** Every locale the block carries a word in: its title, its headings and its text cells. */
export function chartLocales(p: Pick<ChartProps, 'title' | 'table'>): string[] {
  const found = new Set(Object.keys(p.title));
  for (const c of p.table.columns) for (const l of Object.keys(c)) found.add(l);
  for (const r of p.table.rows)
    for (const c of r) if (typeof c !== 'number') for (const l of Object.keys(c)) found.add(l);
  return [...found];
}

/** A name no table holds: an index past the table points at nothing, and the check says so. */
const NOWHERE = '\u0000';

/**
 * The chart in one locale, as the chart core reads it. A label the locale lacks reads as the label
 * of another locale, so a missing translation still draws (and readiness reports it). `id` is the
 * figure's anchor on the page; the drawing entry makes it safe.
 */
export function chartSpec(
  p: Omit<ChartProps, 'share'> & { share?: boolean },
  locale: string,
  id: string
): ChartSpec {
  const columns = p.table.columns.map((c) => labelIn(c, locale));
  const rows = p.table.rows.map((r) => r.map((c) => cellIn(c, locale)));
  const table = { columns, rows };
  const names = seriesOf(p.chart, table);
  const colours = Object.fromEntries(
    names.map((name, i) => [name, p.colours?.[i] ?? defaultSlot(i)])
  ) as Record<string, ChartSlot>;
  const rowName = (i: number) => (rows[i] === undefined ? NOWHERE : String(rows[i][0] ?? ''));
  const note = p.note && labelIn(p.note, locale);
  const a = p.annotation;
  return {
    type: p.chart,
    id,
    title: labelIn(p.title, locale),
    source: labelIn(p.source, locale),
    ...(note ? { note } : {}),
    table,
    colours,
    ...(p.chart === 'ranking' && p.show !== undefined ? { show: p.show } : {}),
    ...(p.chart === 'balance' && p.reference !== undefined
      ? { reference: rowName(p.reference) }
      : {}),
    ...(p.chart === 'line' && p.share ? { share: true } : {}),
    ...(p.chart === 'line' && a
      ? {
          annotation: {
            series: columns[a.series] ?? NOWHERE,
            period: rowName(a.period),
            text: labelIn(a.text, locale),
          },
        }
      : {}),
  };
}

/** Where an issue sits in the props: the cell, the heading, or the prop it is about. */
function pathOf(issue: ChartIssue): (string | number)[] {
  if (issue.row !== undefined && issue.column !== undefined)
    return ['table', 'rows', issue.row, issue.column];
  if (issue.column !== undefined) return ['table', 'columns', issue.column];
  switch (issue.code) {
    case 'columns':
      return ['table', 'columns'];
    case 'rows':
      return ['table', 'rows'];
    case 'no-colour':
      return ['colours'];
    case 'type':
      return ['chart'];
    default:
      return [issue.code];
  }
}

/** What an issue is about, as strings, for a front that words it (`Issue.params`). */
function paramsOf(issue: ChartIssue, spec: ChartSpec, locale: string): Record<string, string> {
  const out: Record<string, string> = { code: issue.code, locale };
  if (issue.row !== undefined) out.row = String(issue.row);
  if (issue.column !== undefined) {
    out.column = String(issue.column);
    out.heading = spec.table.columns[issue.column] ?? '';
  }
  if (issue.value !== undefined) out.value = String(issue.value);
  if (issue.count !== undefined) out.count = String(issue.count);
  if (issue.min !== undefined) out.min = String(issue.min);
  if (issue.max !== undefined && Number.isFinite(issue.max)) out.max = String(issue.max);
  return out;
}

/**
 * Every issue of the chart core, once per place: the check runs per locale, and an issue of the
 * numbers or the shape is the same in each. An empty heading is Mycel's own issue (`heading`):
 * the core counts headings but leaves their words to the table.
 */
function chartRule(parsed: ChartProps, ctx: z.RefinementCtx) {
  const seen = new Set<string>();
  const add = (path: (string | number)[], code: string, params: Record<string, string>) => {
    const key = `${code}@${path.join('.')}`;
    if (seen.has(key)) return;
    seen.add(key);
    ctx.addIssue({ code: 'custom', path, message: `content.chart.${code}`, params });
  };
  for (const locale of chartLocales(parsed)) {
    const spec = chartSpec(parsed, locale, 'check');
    spec.table.columns.forEach((heading, column) => {
      if (!heading.trim())
        add(['table', 'columns', column], 'heading', {
          code: 'heading',
          locale,
          column: String(column),
        });
    });
    for (const issue of checkChart(spec))
      add(pathOf(issue), issue.code, paramsOf(issue, spec, locale));
  }
}

/** The localised fields: title, source, note, every heading and text cell, the annotation. */
function localizedOf(p: ChartProps): LocalField[] {
  const out: LocalField[] = [
    { path: ['title'], value: p.title, required: true },
    { path: ['source'], value: p.source, required: true },
  ];
  if (p.note) out.push({ path: ['note'], value: p.note, required: true });
  p.table.columns.forEach((value, k) =>
    out.push({ path: ['table', 'columns', k], value, required: true })
  );
  p.table.rows.forEach((row, r) =>
    row.forEach((cell, k) => {
      if (typeof cell !== 'number')
        out.push({ path: ['table', 'rows', r, k], value: cell, required: true });
    })
  );
  if (p.chart === 'line' && p.annotation)
    out.push({ path: ['annotation', 'text'], value: p.annotation.text, required: true });
  return out;
}

const only = (...types: ChartType[]) => ({ key: 'chart', is: types });

const fields: readonly BlockField[] = [
  { key: 'chart', kind: 'choice', options: CHART_TYPES },
  { key: 'title', kind: 'text', localized: true },
  { key: 'table', kind: 'chart-table' },
  { key: 'colours', kind: 'chart-colours', optional: 'omit' },
  { key: 'show', kind: 'chart-pick', of: 'count', optional: 'omit', when: only('ranking') },
  { key: 'reference', kind: 'chart-pick', of: 'row', optional: 'omit', when: only('balance') },
  { key: 'share', kind: 'boolean', when: only('line') },
  {
    key: 'annotation',
    kind: 'group',
    optional: 'omit',
    when: only('line'),
    fields: [
      { key: 'series', kind: 'chart-pick', of: 'series' },
      { key: 'period', kind: 'chart-pick', of: 'row' },
      { key: 'text', kind: 'text', localized: true },
    ],
  },
  { key: 'note', kind: 'text', localized: true, multiline: true, optional: 'omit' },
  { key: 'source', kind: 'text', localized: true },
];

// --- examples: one invented study of talk-show guests, every type in nl and en ------------------

const l = (nl: string, en: string) => ({ nl, en });
const SOURCE = l(
  'Bron: voorbeeldtelling van talkshows, 2021-2025',
  'Source: sample count of talk shows, 2021-2025'
);
const LEFT = l('Links', 'Left');
const CENTRE = l('Midden', 'Centre');
const RIGHT = l('Rechts', 'Right');

export const chartExamples = [
  {
    name: 'chart-key-figures',
    props: {
      chart: 'key-figures' as const,
      title: l('Vijf jaar talkshows in cijfers', 'Five years of talk shows in numbers'),
      source: SOURCE,
      table: {
        columns: [l('Wat', 'What'), l('Aantal', 'Number')],
        rows: [
          [l('Uitzendingen', 'Broadcasts'), 1284],
          [l('Gasten', 'Guests'), 3912],
          [l('Uren spreektijd', 'Hours of speaking time'), 2105.5],
        ],
      },
    },
  },
  {
    name: 'chart-bars',
    note: 'The sentence of the research as a chart, with the seats in parliament hatched beside it.',
    props: {
      chart: 'bars' as const,
      title: l(
        'Rechts heeft 39% van de optredens, maar 48% van de spreektijd',
        'The right has 39% of the appearances but 48% of the speaking time'
      ),
      source: SOURCE,
      note: l(
        'De zetels in de Tweede Kamer staan gestreept naast de spreektijd.',
        'The seats in parliament are hatched beside the speaking time.'
      ),
      table: {
        columns: [l('Kant', 'Side'), l('Spreektijd in uren', 'Hours spoken'), l('Zetels', 'Seats')],
        rows: [
          [LEFT, 653.2, 52],
          [CENTRE, 441.6, 38],
          [RIGHT, 1010.7, 60],
        ],
      },
      colours: ['series-1', 'rest', 'series-2'] as ChartSlot[],
    },
  },
  {
    name: 'chart-balance',
    props: {
      chart: 'balance' as const,
      title: l('Wie zit er aan tafel, per programma', 'Who sits at the table, per show'),
      source: SOURCE,
      table: {
        columns: [l('Programma', 'Show'), LEFT, CENTRE, RIGHT],
        rows: [
          [l('Avondtafel', 'Evening table'), 210, 140, 330],
          [l('Zondagspraat', 'Sunday talk'), 180, 120, 260],
          [l('Nachtgesprek', 'Night talk'), 95, 60, 120],
          [l('Tweede Kamer', 'Parliament'), 52, 38, 60],
        ],
      },
      colours: ['series-1', 'rest', 'series-2'] as ChartSlot[],
      reference: 3,
    },
  },
  {
    name: 'chart-line',
    props: {
      chart: 'line' as const,
      title: l('Aandeel optredens per jaar', 'Share of appearances per year'),
      source: SOURCE,
      table: {
        columns: [l('Jaar', 'Year'), LEFT, RIGHT],
        rows: [
          [l('2021', '2021'), 160, 120],
          [l('2022', '2022'), 150, 140],
          [l('2023', '2023'), 130, 175],
          [l('2024', '2024'), 120, 190],
          [l('2025', '2025'), 115, 205],
        ],
      },
      share: true,
      annotation: { series: 2, period: 2, text: l('Verkiezingen', 'Elections') },
    },
  },
  {
    name: 'chart-ranking',
    props: {
      chart: 'ranking' as const,
      title: l('De vaste gasten', 'The regular guests'),
      source: SOURCE,
      table: {
        columns: [l('Gast', 'Guest'), l('Kant', 'Side'), l('Optredens', 'Appearances')],
        rows: [
          [l('Gast A', 'Guest A'), RIGHT, 48],
          [l('Gast B', 'Guest B'), RIGHT, 41],
          [l('Gast C', 'Guest C'), LEFT, 37],
          [l('Gast D', 'Guest D'), CENTRE, 30],
          [l('Gast E', 'Guest E'), RIGHT, 28],
          [l('Gast F', 'Guest F'), LEFT, 22],
        ],
      },
      colours: ['series-2', 'series-1', 'rest'] as ChartSlot[],
      show: 5,
    },
  },
  {
    name: 'chart-waffle',
    props: {
      chart: 'waffle' as const,
      title: l('Van elke honderd gasten', 'Of every hundred guests'),
      source: SOURCE,
      table: {
        columns: [l('Kant', 'Side'), l('Gasten', 'Guests')],
        rows: [
          [LEFT, 31],
          [CENTRE, 21],
          [RIGHT, 48],
        ],
      },
      colours: ['series-1', 'rest', 'series-2'] as ChartSlot[],
    },
  },
];

export const chartDefinition: BlockDefinition<typeof props, 1> = {
  version: 1,
  props,
  fields,
  variants: { chart: CHART_TYPES },
  localized: localizedOf,
  references: () => [],
  examples: chartExamples,
};
