// The chart block's pasted table (MY-324 PR B, brief ontwerpkeuze 4): numbers in the notation of
// the textarea's locale, what a spreadsheet copies (tabs, trailing cells) and what a CSV holds
// (semicolons, quotes), the stored table written back as the same text, and the rule that only
// the defining locale changes shape and numbers while a translation brings its labels.

import { describe, expect, it } from 'vitest';
import { BLOCK_DEFINITIONS, type ChartTableProps } from '@mycel/core';
import { postedValues, propsFromForm, formValues } from './block-form.js';
import { readNumber, readTable, tableText, translateTable } from './chart-table.js';

const bars = BLOCK_DEFINITIONS.chart.examples.find((e) => e.name === 'chart-bars')!
  .props as unknown as { table: ChartTableProps } & Record<string, unknown>;

describe('a number in the textarea', () => {
  it.each([
    ['nl', '1.284', 1284],
    ['nl', '39,5', 39.5],
    ['nl', '39.5', 39.5],
    ['nl', '1.284,5', 1284.5],
    ['nl', '1 284', 1284],
    ['nl', '39%', 39],
    ['en', '1,284', 1284],
    ['en', '39.5', 39.5],
    ['en', '39,5', 39.5],
    ['en', '-2', -2],
  ])('reads %s %s as %s', (locale, text, n) => {
    expect(readNumber(text, locale)).toBe(n);
  });

  it.each(['veel', '', '1,2,3', '1.284,5,6', '12a'])('reads %j as no number', (text) => {
    expect(readNumber(text, 'nl')).toBeNull();
  });
});

describe('a pasted table', () => {
  it('reads a spreadsheet selection: tabs, the trailing empty cells dropped', () => {
    expect(readTable('Kant\tUren\t\nLinks\t1.284\t\nRechts\t39,5\t', 'nl', 'bars')).toEqual({
      columns: ['Kant', 'Uren'],
      rows: [
        ['Links', 1284],
        ['Rechts', 39.5],
      ],
    });
  });

  it('reads a CSV with semicolons and quotes, and keeps text in a number column as text', () => {
    expect(readTable('Kant;"Uren; totaal"\n"Links, ""ver""";veel', 'nl', 'bars')).toEqual({
      columns: ['Kant', 'Uren; totaal'],
      rows: [['Links, "ver"', 'veel']],
    });
  });

  it('keeps a number in a text column as text, by the type', () => {
    expect(readTable('Gast\tPartij\tUren\nA\t2026\t3', 'en', 'ranking').rows).toEqual([
      ['A', '2026', 3],
    ]);
  });

  it('writes the stored table as the text it reads back, per locale', () => {
    for (const locale of ['nl', 'en']) {
      const text = tableText(bars.table, locale);
      const read = readTable(text, locale, 'bars');
      expect(read.columns).toEqual(bars.table.columns.map((c) => c[locale]));
      expect(read.rows).toEqual(
        bars.table.rows.map((r) => r.map((c) => (typeof c === 'number' ? c : c[locale])))
      );
    }
    expect(tableText(bars.table, 'nl')).toContain('\t');
    expect(tableText(undefined, 'nl')).toBe('');
  });
});

describe('a translation of the table', () => {
  const nlOnly: ChartTableProps = {
    columns: [{ nl: 'Kant' }, { nl: 'Uren' }],
    rows: [
      [{ nl: 'Links' }, 39.5],
      [{ nl: 'Rechts' }, 48],
    ],
  };

  it('brings its labels and keeps the numbers and the other locale', () => {
    const read = translateTable(
      nlOnly,
      readTable('Side\tHours\nLeft\t39.5\n\t48', 'en', 'bars'),
      'en'
    );
    expect(read).toEqual({
      table: {
        columns: [
          { nl: 'Kant', en: 'Side' },
          { nl: 'Uren', en: 'Hours' },
        ],
        rows: [
          [{ nl: 'Links', en: 'Left' }, 39.5],
          [{ nl: 'Rechts' }, 48],
        ],
      },
    });
  });

  it('refuses another shape and names the stored one', () => {
    expect(
      translateTable(nlOnly, readTable('Side\tHours\nLeft\t39.5', 'en', 'bars'), 'en')
    ).toEqual({ error: { message: 'editor.chart.shape', values: { columns: '2', rows: '2' } } });
  });

  it('refuses a changed number and names its row, column and stored value', () => {
    expect(
      translateTable(nlOnly, readTable('Side\tHours\nLeft\t39.5\nRight\t50', 'en', 'bars'), 'en')
    ).toEqual({
      error: {
        message: 'editor.chart.number',
        values: { row: '2', column: 'Hours', value: '48' },
      },
    });
  });
});

describe('the chart table in the block form', () => {
  const fields = BLOCK_DEFINITIONS.chart.fields;
  const form = (edit: Record<string, string>) =>
    postedValues({ ...formValues(fields, bars, ['nl', 'en']), ...edit });

  it('lets the default locale change a number and keeps the other locale’s labels', () => {
    const text = tableText(bars.table, 'nl').replace('\t38', '\t40');
    const read = propsFromForm(fields, form({ 'p.table.nl': text }), bars, { defaultLocale: 'nl' });
    expect(read.errors).toEqual([]);
    const table = read.props.table as ChartTableProps;
    expect(table.rows[1]).toEqual([bars.table.rows[1]![0], bars.table.rows[1]![1], 40]);
    expect(table.columns).toEqual(bars.table.columns);
  });

  it('refuses a row less in the default locale while it is translated, and names the locale', () => {
    const text = tableText(bars.table, 'nl').split('\n').slice(0, -1).join('\n');
    const read = propsFromForm(fields, form({ 'p.table.nl': text }), bars, { defaultLocale: 'nl' });
    expect(read.errors).toEqual([
      { name: 'p.table.nl', message: 'editor.chart.translated', values: { locales: 'en' } },
    ]);
    expect(read.props.table).toEqual(bars.table);
  });

  it('takes only that locale’s labels away when its table is emptied, and then allows a row less', () => {
    const emptied = propsFromForm(fields, form({ 'p.table.en': '' }), bars, {
      defaultLocale: 'nl',
    });
    const table = emptied.props.table as ChartTableProps;
    expect(table.columns).toEqual(bars.table.columns.map((c) => ({ nl: c.nl })));
    expect(table.rows.map((r) => r[1])).toEqual(bars.table.rows.map((r) => r[1]));
    const fewer = tableText(table, 'nl').split('\n').slice(0, -1).join('\n');
    const next = { ...bars, table };
    const read = propsFromForm(
      fields,
      postedValues({ ...formValues(fields, next, ['nl']), 'p.table.nl': fewer }),
      next,
      { defaultLocale: 'nl' }
    );
    expect(read.errors).toEqual([]);
    expect((read.props.table as ChartTableProps).rows).toHaveLength(bars.table.rows.length - 1);
  });

  it('keeps every translated label when the default locale adds a row', () => {
    const text = `${tableText(bars.table, 'nl')}\nNieuw\t1\t2`;
    const read = propsFromForm(fields, form({ 'p.table.nl': text }), bars, { defaultLocale: 'nl' });
    expect(read.errors).toEqual([]);
    const table = read.props.table as ChartTableProps;
    expect(table.rows.slice(0, -1)).toEqual(bars.table.rows);
    expect(table.rows.at(-1)).toEqual([{ nl: 'Nieuw' }, 1, 2]);
  });

  it('refuses a number changed in a translation, on that locale’s textarea', () => {
    // As side by side, both textareas posted: the Dutch one as shown, the English one changed.
    const text = tableText(bars.table, 'en').replace('\t38', '\t40');
    const read = propsFromForm(fields, form({ 'p.table.en': text }), bars, { defaultLocale: 'nl' });
    expect(read.errors).toEqual([
      {
        name: 'p.table.en',
        message: 'editor.chart.number',
        values: { row: '2', column: 'Seats', value: '38' },
      },
    ]);
  });
});
