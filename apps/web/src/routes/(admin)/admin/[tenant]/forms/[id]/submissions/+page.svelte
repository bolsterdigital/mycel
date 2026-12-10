<script lang="ts">
  import { pickAny } from '@mycel/core';
  import { PageHeader, Actions, Button, Table, Select, Field } from '#lib/admin/ui/index.js';
  import { formatWhen } from '#lib/admin/format.js';
  import { ui, fill } from '../../../../../../../i18n/index.js';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
</script>

<svelte:head><title>{t('admin.forms.submissions')} · {data.tenant.name}</title></svelte:head>
<main class="page admin">
  <PageHeader
    title={t('admin.forms.submissions')}
    locale={data.locale}
    description={fill(t('admin.forms.retention'), { n: data.page.submissionMonths })}
  />
  <form method="get" class="ui-fields">
    <Field
      id="q"
      name="q"
      label={t('admin.supporters.search')}
      locale={data.locale}
      value={data.q}
    />
    <Select
      id="status"
      name="status"
      label={t('admin.donations.status')}
      locale={data.locale}
      value={data.status}
      options={[
        { value: '', label: t('admin.donations.status.all') },
        { value: 'confirmed', label: t('admin.forms.confirmed') },
        { value: 'unconfirmed', label: t('admin.forms.unconfirmed') },
      ]}
    />
    <Field
      id="from"
      type="date"
      name="from"
      label={t('admin.forms.from')}
      locale={data.locale}
      value={data.from}
    />
    <Field
      id="until"
      type="date"
      name="until"
      label={t('admin.forms.until')}
      locale={data.locale}
      value={data.until}
    />
    <Actions
      ><Button>{t('admin.donations.filter')}</Button><Button href={data.base} variant="link"
        >{t('admin.donations.clear')}</Button
      >{#if data.canExport}<Button form="submission-export" variant="secondary"
          >{t('admin.supporters.export')}</Button
        >{/if}</Actions
    >
  </form>
  {#if data.canExport}<form id="submission-export" method="post" action={data.exportUrl}></form>
    {#if data.page.total > 50000}<p>
        {fill(t('admin.forms.exportMax'), { n: (50000).toLocaleString(data.locale) })}
      </p>{/if}{/if}
  {#if data.page.submissions.length}
    <Table
      id="submissions"
      caption={t('admin.forms.submissions')}
      hideCaption
      stack
      card
      columns={[
        { key: 'date', label: t('admin.donations.date') },
        { key: 'email', label: t('admin.supporters.email') },
        { key: 'summary', label: t('admin.forms.values') },
        { key: 'status', label: t('admin.donations.status') },
      ]}
    >
      {#snippet rows()}{#each data.page.submissions as row (row.id)}
          {@const at = formatWhen(row.createdAt, {
            locale: data.locale,
            zone: data.timeZone,
            relative: data.dateFormat !== 'absolute',
          })}
          <tr
            ><th scope="row" data-label={t('admin.donations.date')}
              ><a href="{data.base}/{row.id}"
                ><time datetime={row.createdAt} title={at.full}>{at.text}</time></a
              ></th
            >
            <td data-label={t('admin.supporters.email')}>{row.email}</td>
            <td data-label={t('admin.forms.values')}
              >{#each row.summary as f}<div>
                  {pickAny(f.label, data.locale, data.tenant.defaultLocale) ?? f.fieldId}: {f.value}
                </div>{/each}</td
            >
            <td data-label={t('admin.donations.status')}
              >{t(
                row.confirmed ? 'admin.forms.confirmed' : 'admin.forms.unconfirmed'
              )}{#if data.failed.includes(row.id)}
                · {t('admin.forms.failedDelivery')}{/if}</td
            ></tr
          >
        {/each}{/snippet}</Table
    >
  {:else}<p>{t('admin.forms.empty')}</p>{/if}
  {#if data.next}<Button href={data.next} variant="secondary">{t('admin.ui.next')}</Button>{/if}
</main>

<style>
  td {
    overflow-wrap: anywhere;
  }
</style>
