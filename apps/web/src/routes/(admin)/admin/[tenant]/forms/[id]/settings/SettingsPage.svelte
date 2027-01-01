<!-- Return paths use only the current tenant and definition. Never follow a supplied URL. -->
<script lang="ts">
  import '#lib/admin/forms/navigation.css';
  import { page } from '$app/state';
  import { formDefinitionName, pick, pickAny } from '@mycel/core';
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
  import {
    mailEditor,
    settingsContext,
    settingsDestination,
  } from '#lib/admin/forms/settings-navigation.js';
  import Mail from '#lib/admin/forms/Mail.svelte';
  import CopyFields from '#lib/admin/forms/CopyFields.svelte';
  import AdminScript from '#lib/admin/trusted/AdminScript.svelte';
  import { ui, refusalCopy } from '../../../../../../../i18n/index.js';
  import type { PageProps } from '../$types';
  let {
    data,
    form,
    notifications,
    confirmations = [],
  }: Pick<PageProps, 'data' | 'form'> & {
    notifications: boolean;
    confirmations?: {
      locale: string;
      status: 'active' | 'unplaced' | 'missing' | 'payment' | 'campaign' | 'follow';
      href: string | null;
    }[];
  } = $props();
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
  const context = $derived(
    settingsContext(query, field && (field.id ?? field.name), data.tenant.locales)
  );
  const suffix = $derived(context.size ? '&' + context : '');
  const draft = $derived(form && 'settingsDraft' in form ? form.settingsDraft : undefined);
  const edit = $derived(
    data.mail && allowed('mailing:send')
      ? mailEditor(definition, data.mail, query.get('editMail') ?? '', draft)
      : ''
  );
  const isEditing = $derived(notifications ? !!edit : allowed('content:publish'));
  const post = $derived(
    '?/settings' + suffix + (edit ? '&' + new URLSearchParams({ editMail: edit }) : '')
  );
  const thanks = $derived(
    draft
      ? Object.fromEntries(
          data.tenant.locales.map((lang) => [lang, draft.fields['thankYou.' + lang] ?? ''])
        )
      : definition.thankYou
  );
  const destinations = $derived([
    { target: 'confirmations', label: t('admin.forms.confirmations'), current: !notifications },
    ...(data.mail || (data.feeds && allowed('connections:configure'))
      ? [{ target: 'notifications', label: t('admin.forms.alerts'), current: notifications }]
      : []),
    { target: 'general', label: t('admin.forms.general') },
    { target: 'fields', label: t(field ? 'admin.forms.returnField' : 'admin.forms.fields') },
    { target: 'inventory', label: t('admin.forms.title') },
  ]);
  const heading = $derived(t(notifications ? 'admin.forms.alerts' : 'admin.forms.confirmations'));
</script>

<svelte:head><title>{heading} · {title}</title><AdminScript src="/_admin/unsaved.js" /></svelte:head
>
<main class="page admin form-workspace">
  <PageHeader {title} locale={data.locale} />
  {#if isEditing}
    <!-- Keep Enter in a text input bound to saving, ahead of the navigation submitters. -->
    <button type="submit" form="settings-editor" hidden>{t('admin.forms.save')}</button>
  {/if}
  <SubNav
    label={t('admin.forms.settings')}
    draftForm={isEditing ? 'settings-editor' : undefined}
    items={destinations.map((item) => ({
      ...item,
      href: settingsDestination(base, context, item.target)!,
      leave: item.target,
    }))}
  />
  {#if draft?.pending}
    <section id="settings-leave" tabindex="-1" aria-labelledby="leave-title">
      <h2 id="leave-title">{t('admin.forms.unsaved')}</h2>
      <input type="hidden" name="pending" value={draft.pending} form="settings-editor" />
      <Actions stack>
        <Button form="settings-editor" name="decision" value="save"
          >{t('admin.forms.continue')}</Button
        >
        <Button
          form="settings-editor"
          name="decision"
          value="stay"
          variant="secondary"
          formaction={post + '#settings-editor'}
          formnovalidate>{t('admin.forms.stay')}</Button
        >
        <Button
          form="settings-editor"
          name="decision"
          value="discard"
          variant="danger"
          formnovalidate>{t('admin.forms.discardDraft')}</Button
        >
      </Actions>
    </section>
  {/if}
  {#if form && 'error' in form && form.action !== 'sendTest'}<Notice
      tone="error"
      title={t('error.summary.title')}><p>{refusalCopy(t, form)}</p></Notice
    >
  {:else if form && 'done' in form}<Notice tone="success"><p>{t('admin.forms.saved')}</p></Notice
    >{/if}
  {#if !notifications}
    <Section id="confirmations" title={heading} locale={data.locale}>
      <form
        id="settings-editor"
        tabindex="-1"
        data-unsaved
        data-dirty={!!draft}
        method="post"
        action={post + '#settings-leave'}
        class="ui-fields"
      >
        <input
          type="hidden"
          name="version"
          value={draft?.fields.version ?? data.definition.version}
        />
        <CopyFields
          prefix="thankYou"
          id="thankYou"
          label={t('admin.forms.thankYou')}
          locale={data.locale}
          value={thanks}
          locales={data.tenant.locales}
          editable={allowed('content:publish')}
          multiline
        />
        {#if allowed('content:publish')}<Actions><Button>{t('admin.forms.save')}</Button></Actions
          >{/if}
      </form>
      <p>{t('admin.forms.thanksPreview')}</p>
      {#each confirmations as { locale: lang, status, href } (lang)}
        <article {lang}>
          <h3>{ui(lang)('thanks.heading')} ({lang})</h3>
          <p>{formDefinitionName(definition, lang, data.tenant.defaultLocale)}</p>
          <p class="ui-prose">{pick(definition.thankYou, lang, data.tenant.defaultLocale)}</p>
          <p lang={data.locale}>{t(`admin.forms.confirmation.${status}`)}</p>
          {#if href}<p class="ui-prose" lang={data.locale}>
              <a {href}>{t('admin.forms.confirmation.open')} ({lang})</a>
            </p>{/if}
        </article>
      {/each}
    </Section>
  {:else}
    {#if data.mail}
      <Section id="form-notifications" title={heading} locale={data.locale}>
        <Mail
          {post}
          {edit}
          {draft}
          {context}
          {base}
          form={definition}
          state={data.mail}
          locale={data.locale}
          locales={data.tenant.locales}
          fallback={data.tenant.defaultLocale}
          editable={allowed('mailing:send')}
        />
      </Section>
    {/if}
    {#if !edit && (data.mail || (data.feeds && allowed('connections:configure')))}
      <Section id="form-mail-preview" title={t('admin.forms.mailPreview')} locale={data.locale}>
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
            {@const label = pickAny(f.label, data.locale, data.tenant.defaultLocale) ?? f.name}
            {#if ['checkbox', 'consent', 'name-consent'].includes(f.type)}<Checkbox
                id="sample-{f.name}"
                name="sample.{f.name}"
                {label}
                checked={sample?.values[f.name] === true}
              />
            {:else if f.type === 'choice' || f.type === 'multiple-choice'}
              <Field id="sample-{f.name}" {label} locale={data.locale}
                >{#snippet control(a)}<select
                    {...a}
                    name="sample.{f.name}"
                    multiple={f.type === 'multiple-choice'}
                    >{#each f.options as o}<option
                        value={o.value}
                        selected={sampleSelected(f.name, o.value)}
                        >{pickAny(o.label, data.locale, data.tenant.defaultLocale) ??
                          o.value}</option
                      >{/each}</select
                  >{/snippet}</Field
              >
            {:else}<Field
                id="sample-{f.name}"
                name="sample.{f.name}"
                {label}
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
      </Section>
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
