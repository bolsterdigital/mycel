<!-- A notification of a form on its own page, under the tabs of the settings. -->
<script lang="ts">
  import { page } from '$app/state';
  import { Actions, Button, Icon, Notice, Section } from '#lib/admin/ui/index.js';
  import { settingsContext, settingsDestination } from '#lib/admin/forms/settings-navigation.js';
  import MailCopy from '#lib/admin/forms/mail/MailCopy.svelte';
  import NotificationEditor from '#lib/admin/forms/mail/NotificationEditor.svelte';
  import { ui, refusalCopy } from '../../../../../../../../../i18n/index.js';
  import SettingsFrame from '../../SettingsFrame.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const t = $derived(ui(data.locale));
  const definition = $derived(data.definition.form);
  const base = $derived(`/admin/${data.tenant.slug}/forms/${definition.id}`);
  const query = $derived(page.url.searchParams);
  const field = $derived(definition.fields.find((f) => (f.id ?? f.name) === query.get('field')));
  const context = $derived(
    settingsContext(query, field && (field.id ?? field.name), data.tenant.locales)
  );
  const suffix = $derived(context.size ? '&' + context : '');
  const editable = $derived(
    data.capabilities.includes('mailing:send') || data.capabilities.includes('tenant:admin')
  );
  const draft = $derived(form && 'settingsDraft' in form ? form.settingsDraft : undefined);
  const shown = $derived(
    data.tenant.locales.find((lang) => lang === draft?.fields.currentPreview) ?? data.contentLocale
  );
  const heading = $derived(data.action?.recipients.join(', ') ?? t('admin.forms.newAction'));
  const tried = $derived(form && 'preview' in form ? form.preview?.mail?.draft : undefined);
  const testMail = $derived(form && 'testMail' in form ? form.testMail : undefined);
  const refused = $derived(
    form && 'error' in form && ['preview', 'sendTest'].includes(form.action ?? '')
      ? form
      : undefined
  );
</script>

<SettingsFrame
  {data}
  {form}
  {base}
  {context}
  {heading}
  post="?/settings{suffix}"
  notifications
  editing={editable}
  saved={query.has('saved') && !form}
  quiet="preview"
>
  <Actions>
    {#if editable}
      <Button
        variant="link"
        form="settings-editor"
        name="leave"
        value="notifications"
        formnovalidate><Icon name="arrow-left" />{t('admin.forms.allNotifications')}</Button
      >
    {:else}
      <Button variant="link" href={settingsDestination(base, context, 'notifications')}
        ><Icon name="arrow-left" />{t('admin.forms.allNotifications')}</Button
      >
    {/if}
  </Actions>
  <Section id="form-notification" title={heading} locale={data.locale}>
    <NotificationEditor
      form={definition}
      state={data.mail}
      action={data.action}
      {draft}
      post="?/settings{suffix}"
      query={suffix}
      locale={data.locale}
      locales={data.tenant.locales}
      fallback={data.tenant.defaultLocale}
      {shown}
      sample={form && 'sample' in form ? form.sample?.values : undefined}
      requestId={data.testRequestId}
      {editable}
      result={tried || testMail || refused ? result : undefined}
    />
  </Section>
</SettingsFrame>

{#snippet result()}
  {#if refused}
    <Notice tone="error"><p>{refusalCopy(t, refused)}</p></Notice>
  {:else if testMail}
    <Notice tone={testMail.status === 'unverified' ? 'error' : 'success'}>
      <p>{t(`admin.forms.testMail.${testMail.status}`)}</p>
    </Notice>
  {:else if tried}
    <article class="ui-card">
      <p>{t(tried.matches ? 'admin.forms.matches' : 'admin.forms.noMatch')}</p>
      <MailCopy copy={tried.copy} locale={data.locale} />
    </article>
  {/if}
{/snippet}

<style>
  /* The heading holds addresses: a hyphen at the end of a line would read as part of them. */
  :global(#form-notification-title) {
    hyphens: none;
    overflow-wrap: anywhere;
  }
</style>
