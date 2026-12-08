<!-- The section inventory follows the stored order, with one entry per site section. -->
<script lang="ts">
  import { pickAny } from '@mycel/core';
  import { Button, OverviewPage, Table } from '#lib/admin/ui/index.js';
  import { ui } from '../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}/sections`);
</script>

<svelte:head><title>{t('admin.sections.title')} · {data.tenant.name}</title></svelte:head>
<OverviewPage
  title={t('admin.sections.title')}
  locale={data.locale}
  listTitle={t('admin.sections.title')}
  empty={data.sections.length ? undefined : { title: t('admin.sections.empty') }}
>
  {#snippet actions()}
    {#if data.write}<Button href="{base}/new">{t('admin.sections.new')}</Button>{/if}
  {/snippet}
  <Table
    id="sections"
    caption={t('admin.sections.title')}
    hideCaption
    stack
    card
    columns={[
      { key: 'name', label: t('admin.sections.name') },
      { key: 'order', label: t('admin.sections.order') },
    ]}
  >
    {#snippet rows()}
      {#each data.sections as section (section.id)}
        {@const name = pickAny(section.title, data.contentLocale, data.tenant.defaultLocale)}
        <tr>
          <th scope="row" data-label={t('admin.sections.name')}>
            {#if data.write}<a href="{base}/{section.id}">{name}</a>{:else}{name}{/if}
          </th>
          <td data-label={t('admin.sections.order')}>{section.order}</td>
        </tr>
      {/each}
    {/snippet}
  </Table>
</OverviewPage>
