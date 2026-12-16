<!-- The site's donations as a list (brief MY-252 PR 2): amount, status, date and who gave, on the
     shared overview pattern and stacked table, so nothing scrolls sideways at 320 CSS px. The
     filter is a plain GET form and paging is links: the page works without JavaScript. A status
     is a word, never colour alone. The filter's two actions stand in one wrapping group (skill
     ui-action-layout). Beside it the second list, the gifts that recur (`recurring/`), behind a
     SubNav of links. -->
<script lang="ts">
  import {
    Actions,
    Badge,
    Button,
    Field,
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
  description={t('admin.donations.intro')}
  listTitle={t('admin.donations.title')}
  empty={data.donations.length
    ? undefined
    : {
        title: t(data.filtered ? 'admin.donations.emptyFiltered' : 'admin.donations.empty'),
        body: data.filtered ? undefined : t('admin.donations.emptyBody'),
      }}
  paging={data.paging}
>
  {#snippet intro()}<SubNav
      label={t('admin.donations.title')}
      items={donationTabs(t, base, 'payments')}
    />{/snippet}
  {#snippet filters()}<form method="get" class="ui-fields">
      <Select
        id="donations-status"
        name="status"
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
        label={t('admin.forms.from')}
        locale={data.locale}
        value={data.dateFrom}
      />
      <Field
        id="donations-until"
        name="dateUntil"
        type="date"
        label={t('admin.forms.until')}
        locale={data.locale}
        value={data.dateUntil}
      />
      <Actions stack>
        <Button>{t('admin.donations.filter')}</Button>
        <Button variant="link" href={base}>{t('admin.donations.clear')}</Button>
        {#if data.exportUrl}
          <Button variant="secondary" form="donation-export">{t('admin.donations.export')}</Button>
        {/if}
      </Actions>
    </form>
    {#if data.exportUrl}
      <form method="post" id="donation-export" action={data.exportUrl}></form>
    {/if}
  {/snippet}
  <Table
    id="donations"
    caption={t('admin.donations.title')}
    hideCaption
    stack
    card
    columns={[
      { key: 'amount', label: t('admin.donations.amount') },
      { key: 'status', label: t('admin.donations.status') },
      { key: 'date', label: t('admin.donations.date') },
      { key: 'giver', label: t('admin.donations.giver') },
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
          <td data-label={t('admin.donations.date')}
            ><time datetime={at.iso} title={at.full}>{at.text}</time></td
          >
          <td data-label={t('admin.donations.giver')} class="donations-giver"
            >{#if d.email && data.linkSupporters}<a
                href="/admin/{data.tenant.slug}/supporters/{d.supporterId}">{d.email}</a
              >{:else if d.supporterId}{t('admin.donations.knownGiver')}{:else}{t(
                'admin.donations.noGiver'
              )}{/if}</td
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
