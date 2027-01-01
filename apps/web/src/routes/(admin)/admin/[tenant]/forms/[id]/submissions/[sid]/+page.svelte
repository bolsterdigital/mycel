<script lang="ts">
  import { pickAny } from '@mycel/core';
  import { Actions, Button, MetaList, Notice, PageHeader, Section } from '#lib/admin/ui/index.js';
  import { formatWhen } from '#lib/admin/format.js';
  import { ui, refusalCopy } from '../../../../../../../../i18n/index.js';
  import type { PageProps } from './$types';
  let { data, form }: PageProps = $props();
  const s = $derived(data.submission),
    t = $derived(ui(data.locale));
  const when = (date: string) =>
    formatWhen(date, { locale: data.locale, zone: data.timeZone, relative: false }).full;
  const values = $derived(
    s.fields.map((f) => ({
      term: pickAny(f.label, s.locale, data.locale) ?? f.fieldId,
      value: f.state === 'discarded' ? t('admin.forms.discarded') : f.text,
    }))
  );
  const confirmation = $derived([
    { term: t('admin.forms.locale'), value: s.locale },
    { term: t('admin.forms.source'), value: s.pageUrl ?? '' },
    { term: t('admin.forms.list'), value: s.list },
    { term: t('admin.forms.consentTextVersion'), value: s.consentTextVersion },
    {
      term: t('admin.forms.confirmation'),
      value: s.confirmedAt ? when(s.confirmedAt) : t('admin.forms.unconfirmed'),
    },
    ...(s.participationConfirmedAt
      ? [{ term: t('admin.forms.signatureConfirmed'), value: when(s.participationConfirmedAt) }]
      : []),
    ...(s.nameConsent === null
      ? []
      : [
          {
            term: t('admin.forms.nameConsent'),
            value: t(s.nameConsent ? 'admin.forms.nameConsent.yes' : 'admin.forms.nameConsent.no'),
          },
        ]),
    ...(s.version ? [{ term: t('admin.forms.definitionVersion'), value: String(s.version) }] : []),
  ]);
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
  <Section id="values" title={t('admin.forms.values')} locale={data.locale}>
    <MetaList items={values} /></Section
  >
  <Section id="confirmation" title={t('admin.forms.confirmation')} locale={data.locale}>
    <MetaList items={confirmation} /></Section
  >
  {#if data.delivery}<Section id="delivery" title={t('admin.forms.status')} locale={data.locale}>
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
        </article>{/each}</Section
    >{/if}
</main>

<style>
  article {
    overflow-wrap: anywhere;
  }
</style>
