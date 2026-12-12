<!-- Payment facts and a confirmed native form post. The dialog works without JavaScript and
     uses the shared action controls at narrow widths and enlarged text. -->
<script lang="ts">
  import {
    Actions,
    Button,
    Dialog,
    MetaList,
    Notice,
    PageHeader,
    Section,
    Table,
  } from '#lib/admin/ui/index.js';
  import { formatWhen } from '#lib/admin/format.js';
  import { paymentStatus } from '#lib/admin/donations/giving.js';
  import { formatMoney } from '#lib/money.js';
  import { fill, refusalCopy, ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const base = $derived(`/admin/${data.tenant.slug}`);
  const payment = $derived(data.donation);
  const amount = $derived(formatMoney(payment.amount, payment.currency, data.locale));
  const giver = $derived(
    data.supporter?.email ??
      t(payment.supporterId ? 'admin.donations.knownGiver' : 'admin.donations.noGiver')
  );
  const now = new Date();
  const when = (iso: string) =>
    formatWhen(iso, {
      locale: data.locale,
      zone: data.timeZone,
      now,
      relative: data.dateFormat !== 'absolute',
    });
  const failed = $derived(form && 'error' in form ? form : null);
</script>

<svelte:head>
  <title
    >{failed ? `${t('error.prefix')} ` : ''}{amount} · {t('admin.donations.title')} · {data.tenant
      .name}</title
  >
</svelte:head>

<main class="page admin">
  <PageHeader
    title={amount}
    locale={data.locale}
    breadcrumb={[
      { label: data.tenant.name, href: base },
      { label: t('admin.donations.title'), href: `${base}/donations` },
      { label: amount },
    ]}
  />

  {#if failed}
    <Notice tone="error" title={t('error.summary.title')}><p>{refusalCopy(t, failed)}</p></Notice>
  {/if}
  {#if data.refund?.reason}
    <Notice tone="warning" title={t('admin.donations.refund.refused')}>
      <p>{t(`admin.donations.refund.reason.${data.refund.reason}`)}</p>
    </Notice>
  {:else if data.refund && data.refund.status !== 'done' && payment.status === 'paid'}
    <Notice tone="info" title={t('admin.donations.refund.requested')}>
      <p>{t('admin.donations.refund.waiting')}</p>
    </Notice>
  {/if}

  <Section id="payment-facts" title={t('admin.giving.facts')} locale={data.locale}>
    <MetaList
      items={[
        { term: t('admin.donations.status'), value: paymentStatus(t, payment.status) },
        { term: t('admin.donations.date'), value: when(payment.createdAt).full },
        {
          term: t('admin.donations.giver'),
          value: giver,
          href: data.supporter ? `${base}/supporters/${data.supporter.id}` : undefined,
        },
        { term: t('admin.donations.providerRef'), value: payment.providerRef },
        ...(payment.subscriptionId
          ? [
              {
                term: t('admin.donations.tab.recurring'),
                value: t('admin.donations.toSubscription'),
                href: `${base}/donations/recurring/${payment.subscriptionId}`,
              },
            ]
          : []),
      ]}
    />
    {#if data.canRefund}
      <Actions stack>
        <Dialog
          id="refund-payment"
          title={t('admin.donations.refund.title')}
          trigger={t('admin.donations.refund.action')}
          locale={data.locale}
        >
          <form method="post" action="?/refund" class="ui-fields">
            <p>{fill(t('admin.donations.refund.confirm'), { amount, giver })}</p>
            <Actions stack><Button>{t('admin.donations.refund.submit')}</Button></Actions>
          </form>
        </Dialog>
      </Actions>
    {/if}
  </Section>

  <Section id="payment-ledger" title={t('admin.giving.ledger')} locale={data.locale}>
    <Table
      id="payment-ledger-table"
      caption={t('admin.giving.ledger')}
      hideCaption
      stack
      card
      level
      columns={[
        { key: 'date', label: t('admin.donations.date') },
        { key: 'status', label: t('admin.donations.status') },
        { key: 'cause', label: t('admin.donations.ledger.source') },
      ]}
    >
      {#snippet rows()}
        {#each data.ledger as entry (entry.id)}
          {@const at = when(entry.at)}
          <tr>
            <th scope="row" data-label={t('admin.donations.date')}
              ><time datetime={at.iso} title={at.full}>{at.text}</time></th
            >
            <td data-label={t('admin.donations.status')}>{paymentStatus(t, entry.status)}</td>
            <td data-label={t('admin.donations.ledger.source')}>
              {t(`admin.giving.cause.${entry.cause}`)}{#if entry.who}
                · {entry.who}{/if}
            </td>
          </tr>
        {/each}
      {/snippet}
    </Table>
  </Section>
</main>
