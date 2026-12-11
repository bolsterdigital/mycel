// The chart block's table as text and back (MY-324, brief ontwerpkeuze 4): what an editor pastes
// from a spreadsheet into one textarea per locale, read into the stored table, and the stored
// table written back as text in that locale. No JavaScript: the server reads the post.
//
// Cells are split by tab, semicolon or comma (the first of those the heading line holds), with
// double quotes as in CSV. The first line is the headings. A cell in a column the type reads as a
// number is read in the notation of the textarea's locale (1.284 and 39,5 in Dutch, 1,284 and
// 39.5 in English; `39%` is 39); anything else stays text, so the chart check in core names the
// cell that is no number. A separator followed by exactly three digits groups thousands; any other
// is the decimal sign, so 39.5 pasted from an English sheet still reads as 39,5 in Dutch.
//
// The locale that defines the table (the document's default locale, or any locale while no other
// has words in the table) may change its shape and numbers; the labels of other locales stay with
// their place. A translation keeps the shape and the numbers and brings only its labels: a
// different shape or number is an error on that textarea, not a silent change of the data.
// Rejected: a grid of inputs and a CSV upload (both declined in the product sketch), and letting
// a translation change numbers (two editors would overwrite each other's figures unseen).

import { CHART_SHAPES, type ChartTableProps, type ChartType } from '@mycel/core';

type Cell = ChartTableProps['rows'][number][number];
type Label = Record<string, string>;

/** A table read from text: headings, and per row a number or a text per cell. */
export interface PastedTable {
  columns: string[];
  rows: (string | number)[][];
}

export type ChartTableError = {
  message: 'editor.chart.shape' | 'editor.chart.number' | 'editor.chart.translated';
  values: Record<string, string>;
};

const SEPARATORS = ['\t', ';', ','] as const;

/** One line split into cells, with CSV quotes. */
function cellsOf(line: string, separator: string): string[] {
  const out: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!;
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (c === separator) {
      out.push(cell.trim());
      cell = '';
    } else cell += c;
  }
  out.push(cell.trim());
  return out;
}

/** The lines of a paste; a newline inside quotes stays in its cell. */
function linesOf(text: string): string[] {
  const out: string[] = [];
  let line = '';
  let quoted = false;
  for (const c of text.replace(/\r\n?/g, '\n')) {
    if (c === '"') quoted = !quoted;
    if (c === '\n' && !quoted) {
      out.push(line);
      line = '';
    } else line += c;
  }
  out.push(line);
  return out.filter((l) => l.trim() !== '');
}

/** Whether `locale` writes a decimal comma (nl, de, fr, ...) or a decimal point (en). */
const decimalComma = (locale: string) =>
  new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === 'decimal')?.value === ',';

/**
 * A number in the notation of `locale`, or null. Spaces and a trailing `%` go; a separator before
 * exactly three digits groups thousands, any other is the decimal sign.
 */
export function readNumber(text: string, locale: string): number | null {
  let s = text.replace(/[\s  ]/g, '').replace(/%$/, '');
  if (!/^-?[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  const [group, decimal] = decimalComma(locale) ? ['.', ','] : [',', '.'];
  const grouped = new RegExp(`^-?\\d{1,3}(\\${group}\\d{3})+(\\${decimal}\\d+)?$`);
  if (grouped.test(s)) s = s.replaceAll(group, '');
  else if (s.includes(group) && s.includes(decimal)) return null;
  // One separator that groups nothing: the other notation's decimal sign.
  s = s.replace(decimal, '.').replace(group, '.');
  if ((s.match(/\./g) ?? []).length > 1) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** A number as the locale writes it, without grouping: 1284 and 39,5 in Dutch. */
export function writeNumber(n: number, locale: string): string {
  return new Intl.NumberFormat(locale, { useGrouping: false, maximumFractionDigits: 10 }).format(n);
}

/** What a column of `type` holds; columns past the list take its last kind. */
const kindOf = (type: ChartType | null, column: number) => {
  if (!type) return null;
  const kinds = CHART_SHAPES[type].kinds;
  return kinds[Math.min(column, kinds.length - 1)] ?? null;
};

/**
 * A paste read as a table. With a type, a cell of a number column is a number when it reads as one
 * (else its text stays, for the chart check to name); without one, any cell that reads as a
 * number is one. Trailing empty cells beyond the headings go (a spreadsheet copies its selection).
 */
export function readTable(text: string, locale: string, type: ChartType | null): PastedTable {
  const lines = linesOf(text);
  const head = lines[0] ?? '';
  const separator = SEPARATORS.find((s) => head.includes(s)) ?? '\t';
  const [columns = [], ...body] = lines.map((l) => cellsOf(l, separator));
  const width = columns.length;
  while (columns.length && columns.at(-1) === '' && width > 0) columns.pop();
  const rows = body.map((cells) => {
    const row = [...cells];
    while (row.length > columns.length && row.at(-1) === '') row.pop();
    return row.map((cell, k) => {
      const kind = kindOf(type, k);
      if (kind !== null && kind !== 'number') return cell;
      const n = readNumber(cell, locale);
      return n === null ? cell : n;
    });
  });
  return { columns, rows };
}

const quote = (cell: string) =>
  /[\t\n"]/.test(cell) || cell.startsWith(' ') ? `"${cell.replaceAll('"', '""')}"` : cell;

/** The stored table as text in `locale`: tabs between cells, a missing label empty. */
export function tableText(table: ChartTableProps | undefined, locale: string): string {
  if (!table || (!table.columns.length && !table.rows.length)) return '';
  const cell = (c: Cell) => (typeof c === 'number' ? writeNumber(c, locale) : (c[locale] ?? ''));
  return [table.columns.map((c) => c[locale] ?? ''), ...table.rows.map((r) => r.map(cell))]
    .map((r) => r.map(quote).join('\t'))
    .join('\n');
}

/** The labels of every locale but `locale`, so a label of this locale can be set on top. */
const others = (label: Label | undefined, locale: string): Label =>
  Object.fromEntries(Object.entries(label ?? {}).filter(([l]) => l !== locale));

/** Whether a locale other than `locale` has a word in the table. */
export function otherLocalesIn(table: ChartTableProps | undefined, locale: string): boolean {
  if (!table) return false;
  const has = (label: Label) => Object.keys(label).some((l) => l !== locale);
  return (
    table.columns.some(has) ||
    table.rows.some((r) => r.some((c) => typeof c !== 'number' && has(c)))
  );
}

/** Every label of a locale other than `locale`, as `place locale text`. */
function otherLabels(table: ChartTableProps, locale: string): string[] {
  const of = (place: string, label: Cell) =>
    typeof label === 'number'
      ? []
      : Object.entries(others(label, locale)).map(([l, text]) => `${place} ${l} ${text}`);
  return [
    ...table.columns.flatMap((c, k) => of(`c${k}`, c)),
    ...table.rows.flatMap((row, r) => row.flatMap((c, k) => of(`r${r}.${k}`, c))),
  ];
}

/**
 * The table this locale defines: its shape, numbers and labels, with the other locales' labels
 * kept at their place. An empty label is stored empty, so the chart check names it. A save in
 * one locale never changes another (edit-form.locale.test.ts), so a paste that would drop a
 * translated label (a row or column less, a label turned number) is an error that names those
 * locales; emptying the table there first takes their labels away (`withoutLocale`).
 */
export function defineTable(
  stored: ChartTableProps | undefined,
  pasted: PastedTable,
  locale: string
): { table: ChartTableProps } | { error: ChartTableError } {
  const label = (before: Cell | Label | undefined, text: string): Label => ({
    ...(before && typeof before !== 'number' ? others(before, locale) : {}),
    [locale]: text,
  });
  const table = {
    columns: pasted.columns.map((text, k) => label(stored?.columns[k], text)),
    rows: pasted.rows.map((row, r) =>
      row.map((cell, k) =>
        typeof cell === 'number' ? cell : label(stored?.rows[r]?.[k] as Cell | undefined, cell)
      )
    ),
  };
  const kept = new Set(otherLabels(table, locale));
  const lost = stored ? otherLabels(stored, locale).filter((l) => !kept.has(l)) : [];
  if (!lost.length) return { table };
  const locales = [...new Set(lost.map((l) => l.split(' ')[1]!))].sort();
  return { error: { message: 'editor.chart.translated', values: { locales: locales.join(', ') } } };
}

/** The table without the labels of `locale`: its translation emptied. */
export function withoutLocale(table: ChartTableProps, locale: string): ChartTableProps {
  return {
    columns: table.columns.map((c) => others(c, locale)),
    rows: table.rows.map((row) => row.map((c) => (typeof c === 'number' ? c : others(c, locale)))),
  };
}

/**
 * This locale's labels on the stored table, which keeps its shape and numbers. A different shape,
 * or a number that differs from the stored one, is an error and changes nothing; an empty cell is
 * a label still to translate.
 */
export function translateTable(
  stored: ChartTableProps,
  pasted: PastedTable,
  locale: string
): { table: ChartTableProps } | { error: ChartTableError } {
  const shape = (row?: number) => ({
    error: {
      message: 'editor.chart.shape' as const,
      values: {
        columns: String(stored.columns.length),
        rows: String(stored.rows.length),
        ...(row === undefined ? {} : { row: String(row + 1) }),
      },
    },
  });
  if (pasted.columns.length !== stored.columns.length || pasted.rows.length !== stored.rows.length)
    return shape();
  const set = (before: Label, text: string): Label =>
    text.trim() ? { ...others(before, locale), [locale]: text } : others(before, locale);
  const rows: Cell[][] = [];
  for (const [r, row] of stored.rows.entries()) {
    const typed = pasted.rows[r]!;
    if (typed.length > row.length) return shape(r);
    const out: Cell[] = [];
    for (const [k, cell] of row.entries()) {
      const given = typed[k] ?? '';
      if (typeof cell === 'number') {
        const n = typeof given === 'number' ? given : readNumber(given, locale);
        if (n !== cell)
          return {
            error: {
              message: 'editor.chart.number',
              values: {
                row: String(r + 1),
                column: stored.columns[k]?.[locale] ?? pasted.columns[k] ?? String(k + 1),
                value: writeNumber(cell, locale),
              },
            },
          };
        out.push(cell);
      } else out.push(set(cell, typeof given === 'number' ? writeNumber(given, locale) : given));
    }
    rows.push(out);
  }
  return {
    table: { columns: stored.columns.map((c, k) => set(c, pasted.columns[k] ?? '')), rows },
  };
}
