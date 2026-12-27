<!-- Subscription activity beside the amounts received, shared by the dashboard and the full
     list. Keep the two calendar months and current expected income visibly separate. -->
<script lang="ts">
  import type { DonationSummary } from '@mycel/core';
  import { Section } from '../ui/index.js';
  import { fill, ui } from '../../../i18n/index.js';
  import { formatMoney } from '../../money.js';

  let {
    summary,
    locale,
    inWidget = false,
  }: { summary: DonationSummary; locale: string; inWidget?: boolean } = $props();
  const t = $derived(ui(locale));
  const number = $derived(new Intl.NumberFormat(locale));
  const months = ['month', 'previousMonth'] as const;
  const kinds = ['donation', 'membership'] as const;
  const reasons = ['donor', 'operator', 'dunning', 'other'] as const;
</script>

<Section
  id="giving-figures"
  title={t('admin.giving.figures.title')}
  {locale}
  level={inWidget ? 3 : 2}
>
  <div class="figures">
    <div class="months">
      {#each months as month (month)}
        <div>
          {#if inWidget}<h4>{t(`admin.giving.figures.${month}`)}</h4>
          {:else}<h3>{t(`admin.giving.figures.${month}`)}</h3>{/if}
          <dl>
            {#each kinds as kind (kind)}
              {@const totals = summary.activity[month][kind]}
              {@const stops = reasons.reduce((sum, reason) => sum + totals.stopped[reason], 0)}
              <div>
                <dt>{t(`admin.giving.kind.${kind}`)}</dt>
                <dd>
                  {fill(t('admin.giving.figures.changes'), {
                    started: number.format(totals.started),
                    stopped: number.format(stops),
                  })}
                </dd>
                {#each reasons as reason (reason)}
                  {#if totals.stopped[reason]}
                    <dd>
                      {fill(t(`admin.giving.figures.stop.${reason}`), {
                        n: number.format(totals.stopped[reason]),
                      })}
                    </dd>
                  {/if}
                {/each}
              </div>
            {/each}
          </dl>
        </div>
      {/each}
    </div>
    <dl>
      <div>
        <dt>{t('admin.giving.figures.expected')}</dt>
        {#each summary.expectedMonthly as row (row.currency)}
          <dd>{formatMoney(row.amount, row.currency, locale)}</dd>
        {:else}
          <dd>{t('admin.giving.figures.noExpected')}</dd>
        {/each}
      </div>
    </dl>
  </div>
</Section>

<style>
  .figures {
    display: grid;
    gap: var(--space-3);
  }
  .months {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
    gap: var(--space-3);
  }
  h3,
  h4,
  dl,
  dd {
    margin: 0;
  }
  dl {
    display: grid;
    gap: var(--space-2);
  }
  dt {
    font-weight: 600;
  }
</style>
