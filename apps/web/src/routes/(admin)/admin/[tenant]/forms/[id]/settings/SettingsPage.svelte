<!-- Return paths use only the current tenant and definition. Never follow a supplied URL. -->
<script lang="ts">
  import '#lib/admin/forms/navigation.css';
  import { page } from '$app/state';
  import { formDefinitionName, pickAny } from '@mycel/core';
  import {
    Actions,
    Button,
    Checkbox,
    Field,
    Notice,
    PageHeader,
    Section,
    SubNav,
  } from '#lib/admin/ui/index.js';
  import Mail from '#lib/admin/forms/Mail.svelte';
  import CopyFields from '#lib/admin/forms/CopyFields.svelte';
  import AdminScript from '#lib/admin/trusted/AdminScript.svelte';
  import { ui, refusalCopy } from '../../../../../../../i18n/index.js';
  import type { PageProps } from '../$types';
  let { data, form, notifications }: Pick<PageProps, 'data' | 'form'> & { notifications: boolean } =
    $props();
  const t = $derived(ui(data.locale));
  const definition = $derived(data.definition.form);
  const title = $derived(formDefinitionName(definition, data.locale, data.tenant.defaultLocale));
  const allowed = (c: string) =>
    data.capabilities.includes(c as (typeof data.capabilities)[number]) ||
    data.capabilities.includes('tenant:admin');
  const preview = $derived(form && 'preview' in form ? form.preview : null);
  const sample = $derived(form && 'sample' in form ? form.sample : null);
  const testMail = $derived(form && 'testMail' in form ? form.testMail : null);
  const sampleText = (name: string) => {
    const value = sample?.values[name];
    return typeof value === 'string' ? value : undefined;
  };
  const sampleSelected = (name: string, option: string) => {
    const value = sample?.values[name];
    return Array.isArray(value) ? value.includes(option) : value === option;
  };
  const mailActions = $derived(
    data.mail?.value.forms.find((entry) => entry.formId === definition.id)?.actions ?? []
  );
  const sampledAction = $derived(
    mailActions.find((action) => action.id === page.url.searchParams.get('mailAction'))
  );

  const base = $derived(`/admin/${data.tenant.slug}/forms/${definition.id}`);
  const query = $derived(page.url.searchParams);
  const field = $derived(definition.fields.find((f) => (f.id ?? f.name) === query.get('field')));
  const context = $derived.by(() => {
    const params = new URLSearchParams();
    if (query.get('from') === 'list') params.set('from', 'list');
    if (field) params.set('field', field.id ?? field.name);
    const lang = query.get('previewLocale');
    if (lang && data.tenant.locales.includes(lang)) params.set('previewLocale', lang);
    const groups = query.get('groups');
    if (
      field &&
      groups &&
      ['none', 'conditions', 'advanced', 'conditions,advanced'].includes(groups)
    )
      params.set('groups', groups);
    return params.toString();
  });
  const suffix = $derived(context ? '&' + context : '');
  const heading = $derived(t(notifications ? 'admin.forms.alerts' : 'admin.forms.confirmations'));
</script>

<svelte:head><title>{heading} · {title}</title><AdminScript src="/_admin/unsaved.js" /></svelte:head
>
<main class="page admin form-workspace">
  <PageHeader {title} locale={data.locale} />
  <details data-settings-navigation>
    <summary>{t('admin.forms.settings')}</summary>
    <p>{t('admin.forms.leaveWarning')}</p>
    <SubNav
      label={t('admin.forms.settings')}
      items={[
        {
          href: base + '/settings/confirmations' + (context ? '?' + context : ''),
          label: t('admin.forms.confirmations'),
          current: !notifications,
        },
        ...(data.mail || (data.feeds && allowed('connections:configure'))
          ? [
              {
                href: base + '/settings/notifications' + (context ? '?' + context : ''),
                label: t('admin.forms.alerts'),
                current: notifications,
              },
            ]
          : []),
        { href: base + '#form-settings', label: t('admin.forms.general') },
        {
          href: base + (context ? '?' + context : '') + (field ? '#edit-field' : '#form-fields'),
          label: t(field ? 'admin.forms.returnField' : 'admin.forms.fields'),
        },
        {
          href: `/admin/${data.tenant.slug}/forms#form-${definition.id}`,
          label: t('admin.forms.title'),
        },
      ]}
    />
  </details>
  <dialog id="settings-leave" class="ui-dialog" aria-labelledby="leave-title">
    <div class="ui-dialog-body">
      <h2 id="leave-title">{t('admin.forms.unsaved')}</h2>
      <p data-several hidden>{t('admin.forms.severalChanges')}</p>
      <Actions stack>
        <Button type="button" data-save>{t('admin.forms.continue')}</Button>
        <Button type="button" variant="secondary" data-stay>{t('admin.forms.stay')}</Button>
        <Button type="button" variant="danger" data-discard>{t('admin.forms.discardDraft')}</Button>
      </Actions>
    </div>
  </dialog>
  <p hidden data-save-error tabindex="-1">{t('admin.forms.saveUnconfirmed')}</p>
  {#if form && 'error' in form && form.action !== 'sendTest'}<Notice
      tone="error"
      title={t('error.summary.title')}><p>{refusalCopy(t, form)}</p></Notice
    >
  {:else if form && 'done' in form}<Notice tone="success"><p>{t('admin.forms.saved')}</p></Notice
    >{/if}
  {#if !notifications}
    <Section id="confirmations" title={heading} locale={data.locale}>
      <form
        data-unsaved
        method="post"
        action="?/definition{suffix}#confirmations"
        class="ui-fields"
      >
        <input type="hidden" name="version" value={data.definition.version} />
        <input type="hidden" name="command" value="settings" />
        <CopyFields
          prefix="thankYou"
          id="thankYou"
          label={t('admin.forms.thankYou')}
          locale={data.locale}
          value={definition.thankYou}
          locales={data.tenant.locales}
          editable={allowed('content:publish')}
          multiline
        />
        {#if allowed('content:publish')}<Actions><Button>{t('admin.forms.save')}</Button></Actions
          >{/if}
      </form>
      <p>{t('admin.forms.thanksPreview')}</p>
      {#each data.tenant.locales as lang}
        <article {lang}>
          <h3>{ui(lang)('admin.forms.thanksHeading')} ({lang})</h3>
          <p>{title}</p>
          <p class="ui-prose">{pickAny(definition.thankYou, lang, data.tenant.defaultLocale)}</p>
        </article>
      {/each}
    </Section>
  {:else}
    {#if data.mail}
      <Section id="form-notifications" title={heading} locale={data.locale}>
        <Mail
          {suffix}
          form={definition}
          state={data.mail}
          locale={data.locale}
          locales={data.tenant.locales}
          fallback={data.tenant.defaultLocale}
          editable={allowed('mailing:send')}
        />
      </Section>
    {/if}
    {#if data.mail || (data.feeds && allowed('connections:configure'))}
      <section id="form-mail-preview">
        <h2>{t('admin.forms.mailPreview')}</h2>
        {#if sampledAction}<p class="mail-preview-recipient">
            {sampledAction.recipients.join(', ')}
          </p>{/if}
        <p>{t('admin.forms.rehearsal')}</p>
        {#if testMail}
          <Notice tone={testMail.status === 'unverified' ? 'error' : 'success'}>
            <p>{t(`admin.forms.testMail.${testMail.status}`)}</p>
          </Notice>
        {:else if form && 'action' in form && form.action === 'sendTest'}
          <Notice tone="error"><p>{refusalCopy(t, form)}</p></Notice>
        {/if}
        <form
          method="post"
          action={sampledAction
            ? `?/preview&mailAction=${sampledAction.id}${suffix}#form-mail-preview`
            : `?/preview${suffix}`}
          class="ui-fields"
        >
          {#if sampledAction}<input type="hidden" name="mailAction" value={sampledAction.id} />{/if}
          {#if sampledAction?.kind === 'notification' && data.testRequestId}
            <input type="hidden" name="requestId" value={data.testRequestId} />
          {/if}
          <Field id="sample-locale" label={t('admin.forms.locale')} locale={data.locale}
            >{#snippet control(a)}<select {...a} name="locale"
                >{#each Object.keys(definition.thankYou) as locale}<option
                    value={locale}
                    selected={locale === sample?.locale}>{locale}</option
                  >{/each}</select
              >{/snippet}</Field
          >
          {#each definition.fields as f}
            {#if ['checkbox', 'consent'].includes(f.type)}<Checkbox
                id="sample-{f.name}"
                name="sample.{f.name}"
                label={f.name}
                checked={sample?.values[f.name] === true}
              />
            {:else if f.type === 'choice' || f.type === 'multiple-choice'}
              <Field id="sample-{f.name}" label={f.name} locale={data.locale}
                >{#snippet control(a)}<select
                    {...a}
                    name="sample.{f.name}"
                    multiple={f.type === 'multiple-choice'}
                    >{#each f.options as o}<option
                        value={o.value}
                        selected={sampleSelected(f.name, o.value)}>{o.value}</option
                      >{/each}</select
                  >{/snippet}</Field
              >
            {:else}<Field
                id="sample-{f.name}"
                name="sample.{f.name}"
                label={f.name}
                locale={data.locale}
                value={sampleText(f.name) ?? (f.type === 'hidden' ? f.value : '')}
              />{/if}
          {/each}
          {#if sampledAction?.kind === 'notification' && data.testRequestId}
            <p>{t('admin.forms.testMailHint')}</p>
          {/if}
          <Actions stack>
            <Button>{t('admin.forms.preview')}</Button>
            {#if sampledAction?.kind === 'notification' && data.testRequestId}
              <Button
                variant="secondary"
                formaction={`?/sendTest&mailAction=${sampledAction.id}${suffix}#form-mail-preview`}
                >{t('admin.forms.sendTestMail')}</Button
              >
            {/if}
          </Actions>
        </form>
        {#if preview?.mail}
          {#if preview.mail.confirmation && !preview.actionId}
            {@render message(preview.mail.confirmation)}
          {/if}
          {#each preview.mail.actions.filter((action) => !preview.actionId || action.actionId === preview.actionId) as action}
            {@const settings = mailActions.find((entry) => entry.id === action.actionId)}
            <article>
              <h3 class="mail-preview-recipient">
                {settings?.kind === 'receipt'
                  ? t('admin.forms.receipt')
                  : settings?.recipients.join(', ')}
                {' · '}
                {t(action.matches ? 'admin.forms.matches' : 'admin.forms.noMatch')}
              </h3>
              {@render message(action.copy)}
            </article>{/each}
        {/if}
        {#each preview?.feeds ?? [] as feed}<p>
            {feed.id}: {feed.failure ??
              t(feed.matches ? 'admin.forms.matches' : 'admin.forms.noMatch')}
          </p>{/each}
      </section>
    {/if}
  {/if}
</main>
{#snippet message(copy: {
  subject: string;
  text: string;
  sources: { subject: 'platform' | 'tenant' | 'local'; text: 'platform' | 'tenant' | 'local' };
})}
  <p><strong>{copy.subject}</strong></p>
  <p class="ui-prose">{copy.text}</p>
  <p>
    {t('admin.forms.source')}: {t(`admin.forms.${copy.sources.subject}` as const)}, {t(
      `admin.forms.${copy.sources.text}` as const
    )}
  </p>
{/snippet}

<style>
  .mail-preview-recipient {
    overflow-wrap: anywhere;
  }
</style>
