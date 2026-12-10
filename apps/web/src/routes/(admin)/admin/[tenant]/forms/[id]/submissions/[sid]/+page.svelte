<script lang="ts">
  import { pickAny } from '@mycel/core';
  import { PageHeader, Actions, Button, Notice } from '#lib/admin/ui/index.js';
  import { formatWhen } from '#lib/admin/format.js';
  import { ui, refusalCopy } from '../../../../../../../../i18n/index.js';
  import type { PageProps } from './$types';
  let { data, form }: PageProps = $props();
  const s = $derived(data.submission),
    t = $derived(ui(data.locale));
  const when = (date: string) =>
    formatWhen(date, { locale: data.locale, zone: data.timeZone, relative: false }).full;
</script>

<svelte:head><title>{t('admin.forms.submission')} · {data.tenant.name}</title></svelte:head>
<main class="page admin">
  <PageHeader
    title={t('admin.forms.submission')}
    locale={data.locale}
    description={when(s.createdAt)}
    breadcrumb={[
      {
        label: t('admin.forms.submissions'),
        href: `/admin/${data.tenant.slug}/forms/${data.formId}/submissions`,
      },
      { label: t('admin.forms.submission') },
    ]}
  />
  {#if form && 'error' in form}<Notice tone="error"><p>{refusalCopy(t, form)}</p></Notice
    >{:else if form}<Notice
      ><p>{t(form.scheduled ? 'admin.connections.done.replay' : 'admin.forms.noReplay')}</p></Notice
    >{/if}
  <h2>{t('admin.forms.values')}</h2>
  <dl>
    {#each s.fields as f}<dt>{pickAny(f.label, s.locale, data.locale) ?? f.fieldId}</dt>
      <dd>
        {f.state === 'discarded'
          ? t('admin.forms.discarded')
          : Array.isArray(f.value)
            ? f.value.join('; ')
            : typeof f.value === 'boolean'
              ? t(f.value ? 'admin.forms.yes' : 'admin.forms.no')
              : (f.value ?? '')}
      </dd>{/each}
  </dl>
  <h2>{t('admin.forms.confirmation')}</h2>
  <dl>
    <dt>{t('admin.forms.locale')}</dt>
    <dd>{s.locale}</dd>
    <dt>{t('admin.forms.source')}</dt>
    <dd>{s.pageUrl ?? ''}</dd>
    <dt>{t('admin.forms.list')}</dt>
    <dd>{s.list}</dd>
    <dt>{t('admin.forms.consentTextVersion')}</dt>
    <dd>{s.consentTextVersion}</dd>
    <dt>{t('admin.forms.confirmation')}</dt>
    <dd>{s.confirmedAt ? when(s.confirmedAt) : t('admin.forms.unconfirmed')}</dd>
    {#if s.participationConfirmedAt}<dt>{t('admin.forms.signatureConfirmed')}</dt>
      <dd>{when(s.participationConfirmedAt)}</dd>{/if}
    {#if s.version}<dt>{t('admin.forms.definitionVersion')}</dt>
      <dd>{s.version}</dd>{/if}
  </dl>
  {#if data.delivery}<h2>{t('admin.forms.status')}</h2>
    {#each data.delivery.actions as action}
      <article>
        <h3>{action.actionId}</h3>
        <p>
          {t(`admin.forms.${action.state}` as const)}{#if action.state !== 'expired'}
            · {t('admin.forms.attempts')}: {action.attempts}{/if}
        </p>
        {#if action.lastError}<p>{action.lastError}</p>{/if}
        <p>{action.version}</p>
        {#if data.canReplay && !['sent', 'abandoned', 'expired'].includes(action.state)}<form
            method="post"
            action="?/replay"
          >
            <input type="hidden" name="eventId" value={action.eventId} /><Actions
              ><Button>{t('admin.forms.replay')}</Button></Actions
            >
          </form>{/if}
      </article>{/each}{/if}
</main>

<style>
  dd,
  article {
    overflow-wrap: anywhere;
  }
  dd {
    white-space: pre-wrap;
  }
</style>
