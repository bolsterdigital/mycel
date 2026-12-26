<!-- How the people in a campaign's count reached the page (`campaign.arrival.get`): one row per
     class that has anyone, unknown last, adding up to the count above. A table and no chart: at
     most seven numbers, which read faster than bars with a legend. Too few to show is a sentence. -->
<script lang="ts">
  import type { CampaignArrivals } from '@mycel/core';
  import { Table } from '#lib/admin/ui/index.js';
  import { fill, ui } from '../../../i18n/index.js';

  let {
    arrivals,
    gifts,
    locale,
  }: {
    arrivals: CampaignArrivals;
    /** A fundraiser counts gifts, any other campaign people. */
    gifts: boolean;
    locale: string;
  } = $props();
  const t = $derived(ui(locale));
  const number = $derived(new Intl.NumberFormat(locale));
  const percent = $derived(new Intl.NumberFormat(locale, { style: 'percent' }));
  const total = $derived(arrivals.parts.reduce((sum, part) => sum + part.count, 0));
</script>

{#if arrivals.status === 'few'}
  <p>
    {fill(t('admin.campaign.arrival.tooFew'), {
      minimum: number.format(arrivals.minimum),
    })}
  </p>
{:else}
  {#if !arrivals.recording}<p>{t('admin.campaign.arrival.off')}</p>{/if}
  <Table
    id="arrivals"
    caption={t('admin.campaign.arrival.caption')}
    hideCaption
    card
    columns={[
      { key: 'class', label: t('admin.campaign.arrival.column') },
      {
        key: 'count',
        label: t(gifts ? 'admin.campaign.result.gifts' : 'admin.campaign.column.count'),
        numeric: true,
      },
      { key: 'share', label: t('admin.campaign.arrival.share'), numeric: true },
    ]}
  >
    {#snippet rows()}
      {#each arrivals.parts.filter((part) => part.count) as part (part.class)}
        <tr>
          <th scope="row">{t(`admin.campaign.arrival.${part.class}`)}</th>
          <td class="numeric">{number.format(part.count)}</td>
          <td class="numeric">{percent.format(part.count / total)}</td>
        </tr>
      {/each}
    {/snippet}
  </Table>
  <p class="muted">{t('admin.campaign.arrival.unknownNote')}</p>
{/if}

<style>
  p {
    margin: 0;
  }
  .muted {
    color: var(--color-muted-fg);
  }
</style>
