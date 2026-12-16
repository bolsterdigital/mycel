// What a chart is and what it accepts, in English, for the core: the block schema checks a
// chart with `checkChart` when it is saved (ADR 004 rule 1), so every front refuses the same
// table for the same reason. This entry reaches only the model, the rules and the words of the
// copy (`datavis/model.ts`, `datavis/teken.ts`, `datavis/taal.ts`), never the drawing, so the core
// that imports it still knows nothing about HTML or SVG (ADR 004 rule 2; ADR 001, amendment of
// 2026-12-10). The words are there for mail, which shows the table without the drawing: its cells
// must read as they do under the chart on the site (`cellText`).
//
// A chart is a type, a small table, a title and a source (datavis' agreement): no free chart
// builder. Each type reads its table one fixed way (`CHART_SHAPES`), and names in the table that
// stand for a series get a colour slot, never a colour. The copy keeps datavis' Dutch names;
// this file and index.ts are the only places that translate them.
// Rejected: translating the copy itself (every update from datavis would become a translation).

import type { Grafiek, Kleur, Melding } from './datavis/model.js';
import { woordenVan, type Taal } from './datavis/taal.js';
import { toets, VORM } from './datavis/teken.js';

/** The six types the core draws, by their English name. */
export const CHART_TYPES = ['key-figures', 'bars', 'balance', 'line', 'ranking', 'waffle'] as const;
export type ChartType = (typeof CHART_TYPES)[number];

/** The datavis type of each, for the drawing entry. */
export const KERN_TYPES = {
  'key-figures': 'kerncijfers',
  bars: 'staven',
  balance: 'balans',
  line: 'lijn',
  ranking: 'ranglijst',
  waffle: 'wafel',
} as const satisfies Record<ChartType, Grafiek['type']>;

/** Colour slots of a site's chart palette: three series, the grey for the rest, the accent. */
export const CHART_SLOTS = ['series-1', 'series-2', 'series-3', 'rest', 'accent'] as const;
export type ChartSlot = (typeof CHART_SLOTS)[number];

/** The datavis slot of each. */
export const KERN_SLOTS = {
  'series-1': 'r1',
  'series-2': 'r2',
  'series-3': 'r3',
  rest: 'rest',
  accent: 'accent',
} as const satisfies Record<ChartSlot, Kleur>;

export type Cell = string | number;

export interface ChartTable {
  /** Column headings; the first column names the row. */
  columns: string[];
  rows: Cell[][];
}

/** One chart in one language: what a block holds, resolved for a locale. */
export interface ChartSpec {
  type: ChartType;
  /** Unique on the page; the anchor of the figure. */
  id: string;
  title: string;
  /** The source line in full ("Source: ..., period"). */
  source: string;
  /** One sentence under the chart, for what belongs with it but is not in it. */
  note?: string;
  table: ChartTable;
  /** Series name to slot; the order is the legend's. */
  colours: Record<string, ChartSlot>;
  /** `ranking`: how many places the drawing shows; the table shows all of them. */
  show?: number;
  /** `balance`: the row drawn hatched below the others, as the comparison. */
  reference?: string;
  /** `line`: draw each period's share instead of the count. */
  share?: boolean;
  /** `line`: one point the reader must see, with a short text always in view. */
  annotation?: { series: string; period: string; text: string };
}

/** What a column holds. Columns past the list take its last kind. */
export type CellKind = 'text' | 'number' | 'date';

export interface ChartShape {
  columns: readonly [min: number, max: number];
  rows: readonly [min: number, max: number];
  kinds: readonly CellKind[];
  /**
   * Where the names that need a colour slot are: a column with a name per row, the headings of
   * a range of columns (to may be Infinity), or nowhere (key figures have no colour).
   */
  series: { column: number } | { headings: readonly [from: number, to: number] } | null;
}

const KIND = { tekst: 'text', getal: 'number', datum: 'date' } as const;

/** What each type accepts, for the hint beside the table field and for `seriesOf`. */
export const CHART_SHAPES = Object.fromEntries(
  CHART_TYPES.map((type) => {
    const v = VORM[KERN_TYPES[type]];
    const series: ChartShape['series'] = !v.kleur
      ? null
      : 'rij' in v.kleur
        ? { column: v.kleur.rij }
        : { headings: v.kleur.koppen };
    const shape: ChartShape = {
      columns: v.kolommen,
      rows: v.rijen,
      kinds: v.soort.map((s) => KIND[s]),
      series,
    };
    return [type, shape];
  })
) as Record<ChartType, ChartShape>;

/** The names that need a colour slot, in the order they first appear. */
export function seriesOf(type: ChartType, table: ChartTable): string[] {
  const s = CHART_SHAPES[type].series;
  if (!s) return [];
  if ('column' in s) {
    const names = table.rows.map((r) => r[s.column]).filter((c) => c !== undefined && c !== '');
    return [...new Set(names.map(String))];
  }
  const [from, to] = s.headings;
  return table.columns.slice(from, Math.min(to, table.columns.length - 1) + 1);
}

export type IssueCode =
  | 'type'
  | 'columns'
  | 'rows'
  | 'empty'
  | 'not-a-number'
  | 'not-a-date'
  | 'no-colour'
  | 'show'
  | 'reference'
  | 'annotation';

const CODE = {
  type: 'type',
  kolommen: 'columns',
  rijen: 'rows',
  leeg: 'empty',
  'geen-getal': 'not-a-number',
  'geen-datum': 'not-a-date',
  'geen-kleur': 'no-colour',
  toon: 'show',
  referentie: 'reference',
  aantekening: 'annotation',
} as const satisfies Record<Melding['code'], IssueCode>;

/**
 * One thing that does not fit. Row and column count from 0, as indexes into `table`; `count`,
 * `min` and `max` come with `columns` and `rows`. `sentence` is datavis' Dutch message, for
 * developers only: a front words an issue from its code in its own catalogue (ADR 007).
 */
export interface ChartIssue {
  code: IssueCode;
  row?: number;
  column?: number;
  value?: Cell;
  count?: number;
  min?: number;
  max?: number;
  sentence: string;
}

/** The chart as datavis models it, for the drawing entry. */
export function toKern(spec: ChartSpec): Grafiek {
  const kleuren = Object.fromEntries(
    Object.entries(spec.colours).map(([name, slot]) => [name, KERN_SLOTS[slot]])
  ) as Record<string, Kleur>;
  const basis = {
    id: spec.id,
    titel: spec.title,
    bron: spec.source,
    ...(spec.note === undefined ? {} : { noot: spec.note }),
    tabel: { kolommen: spec.table.columns, rijen: spec.table.rows },
    kleuren,
  };
  switch (spec.type) {
    case 'ranking':
      return { ...basis, type: 'ranglijst', toon: spec.show ?? spec.table.rows.length };
    case 'balance':
      return {
        ...basis,
        type: 'balans',
        ...(spec.reference === undefined ? {} : { referentie: spec.reference }),
      };
    case 'line': {
      const a = spec.annotation;
      return {
        ...basis,
        type: 'lijn',
        ...(spec.share ? { alsAandeel: true } : {}),
        ...(a ? { aantekening: { reeks: a.series, periode: a.period, tekst: a.text } } : {}),
      };
    }
    case 'key-figures':
      return { ...basis, type: 'kerncijfers' };
    case 'bars':
      return { ...basis, type: 'staven' };
    case 'waffle':
      return { ...basis, type: 'wafel' };
  }
}

const issueOf = (m: Melding): ChartIssue => ({
  code: CODE[m.code],
  ...(m.rij === undefined ? {} : { row: m.rij }),
  ...(m.kolom === undefined ? {} : { column: m.kolom }),
  ...(m.waarde === undefined ? {} : { value: m.waarde }),
  ...(m.aantal === undefined ? {} : { count: m.aantal }),
  ...(m.min === undefined ? {} : { min: m.min }),
  ...(m.max === undefined ? {} : { max: m.max }),
  sentence: m.zin,
});

/**
 * Everything that does not fit, row by row; an empty list is a chart the core can draw. A type
 * that is not one of the six is one issue with code `type`, from stored data a newer build wrote.
 */
export function checkChart(spec: ChartSpec): ChartIssue[] {
  if (!(CHART_TYPES as readonly string[]).includes(spec.type))
    return [{ code: 'type', value: String(spec.type), sentence: `Unknown type "${spec.type}".` }];
  return toets(toKern(spec)).map(issueOf);
}

/** A language the copy words numbers, dates and its fixed phrases in: `nl` or `en`. */
export type ChartLanguage = Taal;

/** The copy's language for a site locale: Dutch for `nl`, English for every other locale. */
export const chartLanguage = (locale: string): ChartLanguage =>
  locale === 'nl' || locale.startsWith('nl-') ? 'nl' : 'en';

/**
 * A cell as the table under the chart words it: a number in the notation of the language, a month
 * or a date written out, text as it is. For a front that shows the table without the drawing
 * (mail). The copy's own `celTekst` (`datavis/kern/html.ts`) cannot be imported here without
 * reaching the drawing, so this reads the same words; a test holds the two together.
 */
export function cellText(cell: Cell, language: ChartLanguage = 'nl'): string {
  const w = woordenVan(language);
  if (typeof cell === 'number') return w.getal(cell);
  if (/^\d{4}-\d{2}-\d{2}$/.test(cell)) return w.datumLang(cell);
  if (/^\d{4}-\d{2}$/.test(cell)) return w.maandNaam(cell);
  return cell;
}
