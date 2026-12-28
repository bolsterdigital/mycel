<!-- The site's monthly and yearly gifts and memberships (MY-254 PR 2 and 4): who gives, how much
     per interval, a gift or which membership, the status, the next charge and failed charges, on the shared overview pattern and stacked table,
     so nothing scrolls sideways at 320 CSS px. The amount is the link to the gift's page. The
     filter is the shared bar, a GET form, and paging is links: the page works without JavaScript.
     A status is a word, never colour alone. The two lists of Donations are links (SubNav), not
     ARIA tabs. The list starts with its work (admin-patterns.md, Page order): what it is waits
     behind the ⓘ beside the title, the export and the gifts that need attention stand beside the
     title, the second only when there are any, and the figures of the month
     stand under the list. Rejected: the figures above it, which put the first gift below the
     fold on a laptop. -->
<script lang="ts">
  import {
    Badge,
    Button,
    FilterBar,
    OverviewPage,
    Select,
    SubNav,
    Table,
  } from '#lib/admin/ui/index.js';
  import GivingFigures from '#lib/admin/donations/GivingFigures.svelte';
  import { formatWhen } from '#lib/admin/format.js';
  import {
    donationTabs,
    givingStatus,
    givingTone,
    perInterval,
  } from '#lib/admin/donations/giving.js';
  import { plural, ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const donations = $derived(`/admin/${data.tenant.slug}/donations`);
  const base = $derived(`${donations}/recurring`);
  const now = new Date();
  const when = (iso: string) =>
    formatWhen(iso, {
      locale: data.locale,
      zone: data.timeZone,
      now,
      relative: data.dateFormat !== 'absolute',
    });
</script>

<svelte:head><title>{t('admin.donations.tab.recurring')} · {data.tenant.name}</title></svelte:head>
<OverviewPage
  title={t('admin.donations.title')}
  locale={data.locale}
  breadcrumb={[
    { label: data.tenant.name, href: `/admin/${data.tenant.slug}` },
    { label: t('admin.donations.title') },
  ]}
  listTitle={t('admin.donations.tab.recurring')}
  hideListTitle
  listInfo={t('admin.giving.intro')}
  empty={data.subscriptions.length
    ? undefined
    : {
        title: t(data.filtered ? 'admin.giving.emptyFiltered' : 'admin.giving.empty'),
        body: data.filtered ? undefined : t('admin.giving.emptyBody'),
      }}
  paging={data.paging}
>
  {#snippet actions()}
    {#if data.failedCount > 0}
      <Button variant="link" href="?attention=failed"
        >{plural(t, 'admin.giving.attention.total', data.failedCount)}</Button
      >
    {/if}
    {#if data.exportUrl}
      <form method="post" action={data.exportUrl}>
        <Button variant="secondary">{t('admin.donations.export')}</Button>
      </form>
    {/if}
  {/snippet}
  {#snippet intro()}<SubNav
      label={t('admin.donations.title')}
      items={donationTabs(t, donations, 'recurring')}
    />{/snippet}
  {#snippet filters()}
    <FilterBar
      label={t('admin.content.list.filter')}
      submit={t('admin.donations.filter')}
      clear={data.filtered ? { href: base, label: t('admin.donations.clear') } : undefined}
    >
      <Select
        id="giving-status"
        name="status"
        size="m"
        label={t('admin.donations.status')}
        locale={data.locale}
        value={data.status}
        options={[
          { value: '', label: t('admin.donations.status.all') },
          ...data.filters.map((s) => ({ value: s, label: givingStatus(t, s) })),
        ]}
      />
      <Select
        id="giving-kind"
        name="kind"
        size="m"
        label={t('admin.giving.kind')}
        locale={data.locale}
        value={data.kind}
        options={[
          { value: '', label: t('admin.giving.kind.all') },
          ...data.kinds.map((k) => ({ value: k, label: t(`admin.giving.kind.${k}`) })),
        ]}
      />
      <Select
        id="giving-attention"
        name="attention"
        size="m"
        label={t('admin.giving.attention')}
        locale={data.locale}
        value={data.attention}
        options={[
          { value: '', label: t('admin.giving.attention.all') },
          { value: 'failed', label: t('admin.giving.attention.failed') },
          { value: 'ended', label: t('admin.giving.attention.ended') },
        ]}
      />
    </FilterBar>
  {/snippet}
  {#snippet after()}<GivingFigures summary={data.summary} locale={data.locale} />{/snippet}
  <Table
    id="giving"
    caption={t('admin.donations.tab.recurring')}
    hideCaption
    stack
    columns={[
      { key: 'amount', label: t('admin.donations.amount') },
      { key: 'kind', label: t('admin.giving.kind') },
      { key: 'status', label: t('admin.donations.status') },
      { key: 'giver', label: t('admin.donations.giver') },
      { key: 'failed', label: t('admin.giving.failed'), numeric: true },
      { key: 'next', label: t('admin.giving.next'), time: true },
    ]}
  >
    {#snippet rows()}{#each data.subscriptions as s (s.id)}
        <tr
          ><th scope="row" data-label={t('admin.donations.amount')}
            ><a href="{base}/{s.id}"
              >{perInterval(t, s.amount, s.currency, s.interval, data.locale)}</a
            ></th
          >
          <td data-label={t('admin.giving.kind')}
            >{s.kind === 'membership' && s.tier
              ? `${t('admin.giving.kind.membership')}: ${s.tier}`
              : t(`admin.giving.kind.${s.kind}`)}</td
          >
          <td data-label={t('admin.donations.status')}
            ><Badge tone={givingTone(s.status)}>{givingStatus(t, s.status)}</Badge></td
          >
          <td data-label={t('admin.donations.giver')} class="giving-giver"
            >{#if s.email && data.linkSupporters}<a
                href="/admin/{data.tenant.slug}/supporters/{s.supporterId}">{s.email}</a
              >{:else if s.supporterId}{t('admin.donations.knownGiver')}{:else}{t(
                'admin.donations.noGiver'
              )}{/if}</td
          >
          <td data-label={t('admin.giving.failed')} class="numeric">{s.failedAttempts}</td>
          <td data-label={t('admin.giving.next')} class="time"
            >{#if s.nextChargeAt}{@const at = when(s.nextChargeAt)}<time
                datetime={at.iso}
                title={at.full}>{at.text}</time
              >{:else}{t('admin.giving.noNext')}{/if}</td
          ></tr
        >
      {/each}{/snippet}
  </Table>
</OverviewPage>

<style>
  .giving-giver {
    overflow-wrap: anywhere;
  }
</style>
