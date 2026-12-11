<!-- The chart block's five colours per mode on the theme screen (MY-324 PR C). A field left empty
     is derived from the role colours above it; the last column shows what a chart draws, as a
     sample, its value and its contrast on the page; under each table one sentence per pair a
     reader may not tell apart. Core checks the same on save (`checkChartPalette`) and refuses only
     a colour chosen here. The fields post with the theme form around this component; a field's
     label is its row, the caption its mode, as in the role tables (with the mode in it the hidden
     label ran past the group at 320 px and 200% text). Rejected: a column in the role tables (a
     chart colour is one colour on the page, not a pair) and a notice only after saving (the
     editor would choose blind). -->
<script lang="ts">
  import {
    THEME_MODES,
    checkChartPalette,
    type ChartColour,
    type ChartDistinction,
    type Palette,
  } from '@mycel/core';
  import { ColorField, Fieldset, Notice, Table } from '#lib/admin/ui/index.js';
  import { fill, ui, type UiKey } from '../../../i18n/index.js';

  let {
    locale,
    stored,
    palette,
    value,
    onpick,
  }: {
    locale: string;
    /** The saved palettes, for the value a field starts with. */
    stored: Record<'light' | 'dark', Palette>;
    /** The palette of a mode as the form holds it now (`live-palette.ts`). */
    palette: (mode: 'light' | 'dark') => Palette;
    /** A field's posted value after a refused save, else `fallback`. */
    value: (name: string, fallback: string) => string;
    /** A chart colour picked, or emptied (''). */
    onpick: (name: string, next: string) => void;
  } = $props();

  const t = $derived(ui(locale));
  /** The labels the chart block's own colour choice uses. */
  const SLOT: Record<ChartColour, UiKey> = {
    series1: 'admin.chart.slot.series-1',
    series2: 'admin.chart.slot.series-2',
    series3: 'admin.chart.slot.series-3',
    rest: 'admin.chart.slot.rest',
    accent: 'admin.chart.slot.accent',
  };
  const label = (c: ChartColour) => t(SLOT[c]);
  const message = (d: ChartDistinction) =>
    fill(t(`admin.site.chart.indistinct.${d.vision}`), { a: label(d.a), b: label(d.b) }) +
    (d.chosen ? '' : ` ${t('admin.site.chart.derivedFails')}`);
</script>

<Fieldset legend={t('admin.site.group.chart')} hint={t('admin.site.chart.hint')}>
  {#each THEME_MODES as mode (mode)}
    {@const report = checkChartPalette(mode, palette(mode))}
    {@const failing = report.distinctions.filter((d) => !d.passes)}
    <Table
      id="site-chart-{mode}"
      caption={t(`admin.site.mode.${mode}`)}
      stack
      columns={[
        { key: 'colour', label: t('admin.site.chart.slot') },
        { key: 'value', label: t('admin.site.chart.choice') },
        { key: 'drawn', label: t('admin.site.chart.drawn') },
      ]}
    >
      {#snippet rows()}
        {#each report.contrast as slot (slot.colour)}
          {@const name = `${mode}.chart.${slot.colour}`}
          <tr>
            <th scope="row">{label(slot.colour)}</th>
            <td data-label={t('admin.site.chart.choice')}>
              <ColorField
                id="site-{mode}-chart-{slot.colour}"
                {name}
                label={label(slot.colour)}
                hideLabel
                {locale}
                value={value(name, stored[mode].chart?.[slot.colour] ?? '')}
                onchange={(next) => onpick(name, next)}
                onclear={() => onpick(name, '')}
              />
            </td>
            <td data-label={t('admin.site.chart.drawn')}>
              <output aria-live="polite" class="drawn"
                ><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"
                  ><rect width="16" height="16" rx="2" fill={slot.value} /></svg
                >{slot.chosen
                  ? ''
                  : `${fill(t('admin.site.chart.derived'), { value: slot.value })} `}{slot.ratio.toFixed(
                  1
                )}:1 ({slot.passes ? t('admin.site.pass') : t('admin.site.fail')})</output
              >
            </td>
          </tr>
        {/each}
      {/snippet}
    </Table>
    <!-- Always present, so a pair that starts or stops failing while picking is announced. -->
    <div id="site-chart-{mode}-pairs" aria-live="polite">
      {#if failing.length}
        <Notice tone="warning" live={false}>
          <ul>
            {#each failing as d (`${d.a}-${d.b}`)}
              <li>{message(d)}</li>
            {/each}
          </ul>
        </Notice>
      {/if}
    </div>
  {/each}
</Fieldset>

<style>
  /* A small sample, then the value and the contrast, wrapping on a narrow screen. */
  .drawn {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.25rem 0.5rem;
  }
  .drawn svg {
    flex: none;
    outline: 1px solid currentColor;
  }
</style>
