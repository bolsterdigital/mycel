// The chart block in core (MY-324 PR B): the schema refuses a table that does not fit with an
// issue per cell that names row, column and heading, a missing translation is readiness and no
// refusal, indexes point into the table, and the type obeys `blocks.chart` like every block.

import { checkChart } from '@mycel/chart/check';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ENTITLEMENTS } from '../../entitlements/model.js';
import { Invoker, zodIssues } from '../../invoke.js';
import { systemPrincipal } from '../../principal.js';
import { MemoryUnitOfWork, TENANT } from '../../testing/index.js';
import { buildRegistry, useCases } from '../../use-cases.js';
import { Block } from '../blocks.js';
import { ContentDocument, readinessIssues } from '../model.js';
import { chartExamples, chartSpec, defaultSlot, type ChartProps } from './chart.js';

const nl = (text: string) => ({ nl: text });
const bars = (over: Partial<Record<keyof ChartProps, unknown>> = {}) => ({
  chart: 'bars',
  title: nl('Spreektijd per kant'),
  source: nl('Bron: voorbeeldtelling'),
  table: {
    columns: [nl('Kant'), nl('Spreektijd')],
    rows: [
      [nl('Links'), 31],
      [nl('Rechts'), 48],
    ],
  },
  ...over,
});
const block = (props: unknown) =>
  ({ id: 'c', type: 'chart' as const, version: 1 as const, props }) as never;
const issuesOf = (props: unknown) => {
  const parsed = Block.safeParse(block(props));
  return parsed.success ? [] : zodIssues(parsed.error);
};

describe('chart block', () => {
  it.each(chartExamples)('$name draws in nl and en', ({ props }) => {
    const stored = Block.parse(block(props)).props as ChartProps;
    for (const locale of ['nl', 'en'])
      expect(checkChart(chartSpec(stored, locale, 'x'))).toEqual([]);
  });

  it('refuses a cell that is no number with its row, column and heading', () => {
    const issues = issuesOf(
      bars({
        table: {
          columns: [nl('Kant'), nl('Spreektijd')],
          rows: [
            [nl('Links'), 31],
            [nl('Rechts'), nl('veel')],
          ],
        },
      })
    );
    expect(issues).toEqual([
      {
        path: 'props.table.rows.1.1',
        message: 'content.chart.not-a-number',
        params: {
          code: 'not-a-number',
          locale: 'nl',
          row: '1',
          column: '1',
          heading: 'Spreektijd',
          value: 'veel',
        },
      },
    ]);
  });

  it('refuses an empty label, an empty heading and a table of the wrong width', () => {
    expect(
      issuesOf(
        bars({
          table: {
            columns: [nl('Kant'), nl('')],
            rows: [[nl(''), 3]],
          },
        })
      ).map((i) => [i.path, i.message])
    ).toEqual([
      ['props.table.columns.1', 'content.chart.heading'],
      ['props.table.rows.0.0', 'content.chart.empty'],
    ]);
    const narrow = issuesOf(bars({ table: { columns: [nl('Kant')], rows: [[nl('Links')]] } }));
    expect(narrow).toMatchObject([
      {
        path: 'props.table.columns',
        message: 'content.chart.columns',
        params: { count: '1', min: '2', max: '3' },
      },
    ]);
  });

  it('reports an issue of the numbers once, not once per locale', () => {
    const issues = issuesOf(
      bars({
        title: { nl: 'Spreektijd', en: 'Speaking time' },
        table: {
          columns: [
            { nl: 'Kant', en: 'Side' },
            { nl: 'Spreektijd', en: 'Time' },
          ],
          rows: [[{ nl: 'Links', en: 'Left' }, -4]],
        },
      })
    );
    expect(issues.map((i) => i.path)).toEqual(['props.table.rows.0.1']);
  });

  it('saves a locale without labels and leaves it to readiness', () => {
    const props = bars({ title: { nl: 'Spreektijd', en: 'Speaking time' } });
    expect(issuesOf(props)).toEqual([]);
    const doc = ContentDocument.parse({
      type: 'page',
      defaultLocale: 'nl',
      locales: ['nl', 'en'],
      title: { nl: 'Titel', en: 'Title' },
      blocks: [block(props)],
    });
    expect(readinessIssues(doc, 'nl')).toEqual([]);
    expect(readinessIssues(doc, 'en').map((i) => i.path)).toEqual([
      'blocks.0.props.source',
      'blocks.0.props.table.columns.0',
      'blocks.0.props.table.columns.1',
      'blocks.0.props.table.rows.0.0',
      'blocks.0.props.table.rows.1.0',
    ]);
    // Drawn in en meanwhile with the nl labels: a preview shows the chart, not a gap.
    const spec = chartSpec(Block.parse(block(props)).props as ChartProps, 'en', 'c');
    expect(spec.table.columns).toEqual(['Kant', 'Spreektijd']);
    expect(spec.title).toBe('Speaking time');
  });

  it('points by index: a reference or annotation past the table is refused', () => {
    const balance = chartExamples.find((e) => e.props.chart === 'balance')!.props;
    expect(issuesOf({ ...balance, reference: 9 }).map((i) => i.message)).toEqual([
      'content.chart.reference',
    ]);
    const line = chartExamples.find((e) => e.props.chart === 'line')!.props;
    expect(
      issuesOf({ ...line, annotation: { ...line.annotation, series: 7 } }).map((i) => i.message)
    ).toEqual(['content.chart.annotation']);
    // A translated series name keeps its colour and its annotation: both point by index.
    const spec = chartSpec(Block.parse(block(line)).props as ChartProps, 'en', 'c');
    expect(spec.annotation).toEqual({ series: 'Right', period: '2023', text: 'Elections' });
  });

  it('gives a series without a stored slot the default: series 1 to 3, then grey', () => {
    const spec = chartSpec(
      Block.parse(
        block(
          bars({
            colours: ['accent'],
            table: {
              columns: [nl('Partij'), nl('Zetels')],
              rows: ['A', 'B', 'C', 'D', 'E'].map((p, i) => [nl(p), i + 1]),
            },
          })
        )
      ).props as ChartProps,
      'nl',
      'c'
    );
    expect(spec.colours).toEqual({
      A: 'accent',
      B: 'series-2',
      C: 'series-3',
      D: 'rest',
      E: 'rest',
    });
    expect([0, 1, 2, 3].map(defaultSlot)).toEqual(['series-1', 'series-2', 'series-3', 'rest']);
  });

  it('carries the issue params through the invoker, and reads the table back as data', async () => {
    const invoker = new Invoker(buildRegistry(), new MemoryUnitOfWork());
    const admin = systemPrincipal(TENANT, 'test');
    const document = (props: unknown) => ({
      type: 'page' as const,
      defaultLocale: 'nl',
      locales: ['nl'],
      title: nl('Grafiek'),
      blocks: [block(props)],
    });
    await expect(
      invoker.run(useCases.createItem, admin, {
        slug: 'kapot',
        document: document(
          bars({ table: { columns: [nl('Kant'), nl('Tijd')], rows: [[nl('x')]] } })
        ),
      })
    ).rejects.toMatchObject({
      code: 'invalid_input',
      issues: [
        {
          path: 'document.blocks.0.props.table.rows.0.1',
          message: 'content.chart.not-a-number',
          params: { row: '0', column: '1', heading: 'Tijd' },
        },
      ],
    });
    const { item } = await invoker.run(useCases.createItem, admin, {
      slug: 'grafiek',
      document: document(bars()),
    });
    const got = await invoker.run(useCases.getItem, admin, { itemId: item.id });
    expect(got.revision.document.blocks[0]!.props).toMatchObject({
      chart: 'bars',
      table: {
        rows: [
          [{ nl: 'Links' }, 31],
          [{ nl: 'Rechts' }, 48],
        ],
      },
    });
  });

  it('is refused where the site switched it off (ADR 015)', async () => {
    const invoker = new Invoker(buildRegistry(), new MemoryUnitOfWork());
    const off = systemPrincipal(TENANT, 'test', {
      entitlements: { ...DEFAULT_ENTITLEMENTS, blocks: { chart: false } },
      status: 'active',
    });
    await expect(
      invoker.run(useCases.createItem, off, {
        slug: 'grafiek',
        document: {
          type: 'page',
          defaultLocale: 'nl',
          locales: ['nl'],
          title: nl('Grafiek'),
          blocks: [block(bars())],
        },
      })
    ).rejects.toMatchObject({
      code: 'limit_exceeded',
      issues: [{ message: 'entitlements.feature-off' }],
    });
  });
});
