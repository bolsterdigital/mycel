<!-- The thanks after a form, or the overview of its mail; one notification has a page of its own. -->
<script lang="ts">
  import { page } from '$app/state';
  import { formDefinitionName, pick } from '@mycel/core';
  import { Actions, Button, Field, Section } from '#lib/admin/ui/index.js';
  import { mailEditor, settingsContext } from '#lib/admin/forms/settings-navigation.js';
  import Mail from '#lib/admin/forms/mail/Mail.svelte';
  import CopyFields from '#lib/admin/forms/CopyFields.svelte';
  import MailCopy from '#lib/admin/forms/mail/MailCopy.svelte';
  import SampleFields from '#lib/admin/forms/mail/SampleFields.svelte';
  import SettingsFrame from './SettingsFrame.svelte';
  import { ui } from '../../../../../../../i18n/index.js';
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
  const allowed = (c: string) =>
    data.capabilities.includes(c as (typeof data.capabilities)[number]) ||
    data.capabilities.includes('tenant:admin');
  const preview = $derived(form && 'preview' in form ? form.preview : null);
  const sample = $derived(form && 'sample' in form ? form.sample : null);
  const mailActions = $derived(
    data.mail?.value.forms.find((entry) => entry.formId === definition.id)?.actions ?? []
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
  const heading = $derived(t(notifications ? 'admin.forms.alerts' : 'admin.forms.confirmations'));
</script>

<SettingsFrame {data} {form} {base} {context} {post} {heading} {notifications} editing={isEditing}>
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
        <p>{t('admin.forms.rehearsal')}</p>
        <form method="post" action="?/preview{suffix}" class="ui-fields">
          <Field id="sample-locale" label={t('admin.forms.locale')} locale={data.locale}
            >{#snippet control(a)}<select {...a} name="locale"
                >{#each Object.keys(definition.thankYou) as locale}<option
                    value={locale}
                    selected={locale === sample?.locale}>{locale}</option
                  >{/each}</select
              >{/snippet}</Field
          >
          <SampleFields
            form={definition}
            locale={data.locale}
            fallback={data.tenant.defaultLocale}
            values={sample?.values}
          />
          <Actions><Button>{t('admin.forms.preview')}</Button></Actions>
        </form>
        {#if preview?.mail}
          {#if preview.mail.confirmation}
            <MailCopy copy={preview.mail.confirmation} locale={data.locale} />
          {/if}
          {#each preview.mail.actions as action}
            {@const settings = mailActions.find((entry) => entry.id === action.actionId)}
            <article>
              <h3 class="mail-preview-recipient">
                {settings?.kind === 'receipt'
                  ? t('admin.forms.receipt')
                  : settings?.recipients.join(', ')}
                {' · '}
                {t(action.matches ? 'admin.forms.matches' : 'admin.forms.noMatch')}
              </h3>
              <MailCopy copy={action.copy} locale={data.locale} />
            </article>{/each}
        {/if}
        {#each preview?.feeds ?? [] as feed}<p>
            {feed.id}: {feed.failure ??
              t(feed.matches ? 'admin.forms.matches' : 'admin.forms.noMatch')}
          </p>{/each}
      </Section>
    {/if}
  {/if}
</SettingsFrame>

<style>
  .mail-preview-recipient {
    overflow-wrap: anywhere;
  }
</style>
