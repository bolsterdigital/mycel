<!-- How a campaign's count came about in a period: the period and what it added up to, a
     bar per step, and the same numbers in a table behind a fold. The form is the dashboard's
     "Sign-ups" bars: an SVG drawn with attributes (the admin CSP has no `unsafe-inline`), hidden
     from assistive technology, since the table carries every number. Each step has a full-height
     hover area with its date and number, so a low bar is as easy to point at as a high one. A
     fundraiser's step can be negative, a refund after the gift, and then hangs under the line.
     The bars never grow wider than a finger, so three days do not fill a screen. Rejected: a
     running total (the people without a date would have to start somewhere on the line) and a
     chart library (JavaScript for a row of rectangles). -->
<script lang="ts">
  import { dateLocale } from '@mycel/core';
  import type { CampaignCourse } from '@mycel/core';
  import { Table, Fold } from '#lib/admin/ui/index.js';
  import { formatMoney } from '../../money.js';
  import { fill, plural, ui } from '../../../i18n/index.js';

  let { course, locale }: { course: CampaignCourse; locale: string } = $props();
  const t = $derived(ui(locale));
  const number = $derived(new Intl.NumberFormat(locale));
  const dates = $derived(
    new Intl.DateTimeFormat(dateLocale(locale), {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'UTC',
    })
  );
  type Step = CampaignCourse['steps'][number];
  const span = (s: { from: string; until: string }) =>
    dates.formatRange(new Date(`${s.from}T12:00:00Z`), new Date(`${s.until}T12:00:00Z`));
  const money = (minor: number) =>
    course.money ? formatMoney(minor, course.money.currency, locale) : '';
  const value = (s: Step) => s.money?.net ?? s.participants;
  const text = (n: number) => (course.money ? money(n) : number.format(n));

  const values = $derived(course.steps.map(value));
  const top = $derived(Math.max(0, ...values));
  const bottom = $derived(Math.min(0, ...values));
  const quiet = $derived(course.steps.every((s) => s.participants === 0 && !s.money?.returned));
  const best = $derived(course.steps[values.indexOf(top)]);
  /** Bar geometry in the SVG's own units: bars of 8 with a gap of 2, 100 high. */
  const HEIGHT = 100;
  const scale = $derived(HEIGHT / Math.max(1, top - bottom));
  const line = $derived(top * scale);
  const height = (n: number) => (n ? Math.max(2, Math.abs(n) * scale) : 0);
  const width = $derived(course.steps.length * 10);
</script>

<p class="period">{span(course)}</p>
<dl class="totals">
  {#if course.money}
    <div>
      <dt>{t('admin.campaign.result.net')}</dt>
      <dd>{money(course.money.net)}</dd>
    </div>
    <div>
      <dt>{t('admin.campaign.result.gifts')}</dt>
      <dd>{number.format(course.participants)}</dd>
    </div>
    {#if course.money.returned}
      <div>
        <dt>{t('admin.campaign.result.returned')}</dt>
        <dd>{money(course.money.returned)}</dd>
      </div>
    {/if}
  {:else}
    <div>
      <dt>{t('admin.campaign.result.inPeriod')}</dt>
      <dd>{number.format(course.participants)}</dd>
    </div>
  {/if}
</dl>

{#if quiet}
  <p class="muted">{t('admin.campaign.result.quiet')}</p>
{:else}
  <div class="chart">
    {#if best && top > 0}
      <p class="muted">
        {fill(t(`admin.campaign.result.best.${course.step}`), { n: text(top), when: span(best) })}
      </p>
    {/if}
    <svg
      width={course.steps.length * 24}
      viewBox="0 0 {width} {HEIGHT}"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
    >
      {#each course.steps as step, i (step.from)}
        {@const n = value(step)}
        {#if n}<rect
            class="bar"
            x={i * 10 + 1}
            y={n > 0 ? line - height(n) : line}
            width="8"
            height={height(n)}
          />{/if}
        <rect class="hover" x={i * 10} y="0" width="10" height={HEIGHT}
          ><title>{span(step)}: {text(n)}</title></rect
        >
      {/each}
      <line x1="0" y1={line} x2={width} y2={line} />
    </svg>
  </div>
  <Fold label={t(`admin.campaign.result.table.${course.step}`)}>
    <Table
      id="course"
      caption={t(`admin.campaign.result.table.${course.step}`)}
      hideCaption
      columns={[
        { key: 'period', label: t('admin.campaign.result.period') },
        ...(course.money
          ? [
              { key: 'net', label: t('admin.campaign.result.net'), numeric: true },
              { key: 'gifts', label: t('admin.campaign.result.gifts'), numeric: true },
            ]
          : [{ key: 'count', label: t('admin.campaign.column.count'), numeric: true }]),
      ]}
    >
      {#snippet rows()}
        {#each course.steps as step (step.from)}
          <tr>
            <th scope="row">{span(step)}</th>
            {#if step.money}<td class="numeric">{money(step.money.net)}</td>{/if}
            <td class="numeric">{number.format(step.participants)}</td>
          </tr>
        {/each}
      {/snippet}
    </Table>
  </Fold>
{/if}
{#if course.undated}
  <p class="muted">
    {plural(t, 'admin.campaign.result.undated', course.undated, {
      n: number.format(course.undated),
    })}
  </p>
{/if}

<style>
  .period {
    margin: 0;
    font-weight: 600;
  }
  .muted {
    margin: 0;
    color: var(--color-muted-fg);
  }
  .totals {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-3);
    margin: 0;
  }
  .totals dt {
    color: var(--color-muted-fg);
  }
  .totals dd {
    margin: 0;
    font-size: var(--step-2);
    font-weight: 700;
    line-height: 1.1;
  }
  .chart {
    display: grid;
    gap: var(--space-1);
  }
  svg {
    max-width: 100%;
    height: 8rem;
  }
  .bar {
    fill: var(--color-primary-bg);
  }
  .hover {
    fill: transparent;
  }
  .hover:hover {
    fill: color-mix(in srgb, var(--color-primary-bg) 18%, transparent);
  }
  line {
    stroke: var(--color-border-strong);
    stroke-width: 1;
    vector-effect: non-scaling-stroke;
  }
  @media (forced-colors: active) {
    .bar {
      fill: CanvasText;
    }
    line {
      stroke: CanvasText;
    }
  }
</style>
