<!-- The site's donations as a list (brief MY-252 PR 2): amount, status, who gave and the date, on
     the shared overview pattern and stacked table, so nothing scrolls sideways at 320 CSS px. The
     filter is the shared bar, a GET form, and paging is links: the page works without JavaScript.
     A status is a word, never colour alone. The list starts with its work (admin-patterns.md,
     Page order): what the list is waits behind the ⓘ beside the title, and the export stands
     beside the title, since it takes the filter in view. Beside
     it the second list, the gifts that recur (`recurring/`), behind a SubNav of links. -->
<script lang="ts">
  import {
    Badge,
    Button,
    Field,
    FilterBar,
    OverviewPage,
    Select,
    SubNav,
    Table,
  } from '#lib/admin/ui/index.js';
  import { donationTabs, paymentStatus, paymentTone } from '#lib/admin/donations/giving.js';
  import { formatWhen } from '#lib/admin/format.js';
  import { formatMoney } from '#lib/money.js';
  import { ui } from '../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}/donations`);
  const now = new Date();
  const when = (iso: string) =>
    formatWhen(iso, {
      locale: data.locale,
      zone: data.timeZone,
      now,
      relative: data.dateFormat !== 'absolute',
    });
</script>

<svelte:head><title>{t('admin.donations.title')} · {data.tenant.name}</title></svelte:head>
<OverviewPage
  title={t('admin.donations.title')}
  locale={data.locale}
  breadcrumb={[
    { label: data.tenant.name, href: `/admin/${data.tenant.slug}` },
    { label: t('admin.donations.title') },
  ]}
  listTitle={t('admin.donations.title')}
  listInfo={t('admin.donations.intro')}
  empty={data.donations.length
    ? undefined
    : {
        title: t(data.filtered ? 'admin.donations.emptyFiltered' : 'admin.donations.empty'),
        body: data.filtered ? undefined : t('admin.donations.emptyBody'),
      }}
  paging={data.paging}
>
  {#snippet actions()}
    {#if data.exportUrl}
      <form method="post" action={data.exportUrl}>
        <Button variant="secondary">{t('admin.donations.export')}</Button>
      </form>
    {/if}
  {/snippet}
  {#snippet intro()}<SubNav
      label={t('admin.donations.title')}
      items={donationTabs(t, base, 'payments')}
    />{/snippet}
  {#snippet filters()}
    <FilterBar
      label={t('admin.content.list.filter')}
      submit={t('admin.donations.filter')}
      clear={data.filtered ? { href: base, label: t('admin.donations.clear') } : undefined}
    >
      <Select
        id="donations-status"
        name="status"
        size="m"
        label={t('admin.donations.status')}
        locale={data.locale}
        value={data.status}
        options={[
          { value: '', label: t('admin.donations.status.all') },
          ...data.filters.map((s) => ({ value: s, label: paymentStatus(t, s) })),
        ]}
      />
      <Select
        id="donations-kind"
        name="givingKind"
        size="m"
        label={t('admin.giving.kind')}
        locale={data.locale}
        value={data.givingKind}
        options={[
          { value: '', label: t('admin.giving.kind.all') },
          ...data.givingKinds.map((value) => ({
            value,
            label: t(`admin.donations.kind.${value}`),
          })),
        ]}
      />
      <Field
        id="donations-from"
        name="dateFrom"
        type="date"
        size="s"
        label={t('admin.forms.from')}
        locale={data.locale}
        value={data.dateFrom}
      />
      <Field
        id="donations-until"
        name="dateUntil"
        type="date"
        size="s"
        label={t('admin.forms.until')}
        locale={data.locale}
        value={data.dateUntil}
      />
    </FilterBar>
  {/snippet}
  <Table
    id="donations"
    caption={t('admin.donations.title')}
    hideCaption
    stack
    columns={[
      { key: 'amount', label: t('admin.donations.amount') },
      { key: 'status', label: t('admin.donations.status') },
      { key: 'giver', label: t('admin.donations.giver') },
      { key: 'date', label: t('admin.donations.date'), time: true },
    ]}
  >
    {#snippet rows()}{#each data.donations as d (d.id)}
        {@const at = when(d.createdAt)}
        <tr
          ><th scope="row" data-label={t('admin.donations.amount')}
            ><a href={`${base}/${d.id}`}>{formatMoney(d.amount, d.currency, data.locale)}</a></th
          >
          <td data-label={t('admin.donations.status')}
            ><Badge tone={paymentTone(d.status)}>{paymentStatus(t, d.status)}</Badge></td
          >
          <td data-label={t('admin.donations.giver')} class="donations-giver"
            >{#if d.email && data.linkSupporters}<a
                href="/admin/{data.tenant.slug}/supporters/{d.supporterId}">{d.email}</a
              >{:else if d.supporterId}{t('admin.donations.knownGiver')}{:else}{t(
                'admin.donations.noGiver'
              )}{/if}</td
          >
          <td data-label={t('admin.donations.date')} class="time"
            ><time datetime={at.iso} title={at.full}>{at.text}</time></td
          ></tr
        >
      {/each}{/snippet}
  </Table>
</OverviewPage>

<style>
  .donations-giver {
    overflow-wrap: anywhere;
  }
</style>
