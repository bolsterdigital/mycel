<!-- Complete native form administration uses the same registry boundaries as every front. -->
<script lang="ts">
  import { page } from '$app/state';
  import { formDefinitionName } from '@mycel/core';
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
  import Form from '#lib/blocks/Form.svelte';
  import { toRenderForm } from '#lib/blocks/render-form.js';
  import { blockCopy } from '#lib/blocks/copy.js';
  import Definition from '#lib/admin/forms/Definition.svelte';
  import FieldEditor from '#lib/admin/forms/FieldEditor.svelte';
  import { fieldTypes } from '#lib/admin/forms/field-types.js';
  import Settings from '#lib/admin/forms/Settings.svelte';
  import Mail from '#lib/admin/forms/Mail.svelte';
  import Feeds from '#lib/admin/forms/Feeds.svelte';
  import { ui, refusalCopy } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';
  let { data, form }: PageProps = $props();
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
  const selected = $derived(page.url.searchParams.get('field'));
  const previewLocale = $derived(
    data.tenant.locales.find((locale) => locale === page.url.searchParams.get('previewLocale')) ??
      data.contentLocale
  );
  const rendered = $derived(
    toRenderForm(
      { form: definition, membership: data.membership },
      previewLocale,
      data.tenant.defaultLocale
    )
  );
  const draft = $derived(form && 'draft' in form ? form.draft : undefined);
  const removed = $derived(
    draft?.values.fieldId &&
      !definition.fields.some((field) => (field.id ?? field.name) === draft.values.fieldId)
      ? fieldTypes.find((type) => type === draft.values.type)
      : undefined
  );
  const editing = $derived(
    allowed('content:publish') && (!!selected || page.url.searchParams.has('newField'))
  );
  const reorder = $derived(
    allowed('content:publish') && !editing && page.url.searchParams.get('reorder') === '1'
  );
  const moveError = $derived(reorder && form && 'error' in form ? refusalCopy(t, form) : null);
</script>

<svelte:head
  ><title
    >{t('admin.forms.title')} · {formDefinitionName(
      definition,
      data.locale,
      data.tenant.defaultLocale
    )}</title
  ></svelte:head
>
<main class="page admin">
  {#if editing && !removed}<button
      hidden
      form="field-editor"
      name="command"
      value="field"
      data-default-submit>{t('admin.forms.save')}</button
    >{/if}
  <PageHeader
    {title}
    locale={data.locale}
    breadcrumb={editing || removed
      ? []
      : [
          { label: t('admin.forms.title'), href: `/admin/${data.tenant.slug}/forms` },
          { label: title },
        ]}
  />
  {#if removed}
    <div id="field-response" tabindex="-1">
      <Notice tone="error" title={t('admin.forms.removedDraft.title')}>
        <p>{t('admin.forms.removedDraft.help')}</p>
      </Notice>
    </div>
  {:else if draft?.failed && form && 'error' in form}
    <div id="field-response" tabindex="-1">
      <Notice tone="error" title={t('error.summary.title')}
        ><p>
          {#if draft.invalidLength && form.error !== 'admin.forms.conflict'}<a
              href="#edit-maxLength">{t('admin.forms.lengthError')}</a
            >{:else}{refusalCopy(t, form)}{/if}
        </p></Notice
      >
    </div>
  {:else if form && 'error' in form && form.action !== 'sendTest' && !moveError}<Notice
      tone="error"
      title={t('error.summary.title')}><p>{refusalCopy(t, form)}</p></Notice
    >{:else if form && 'done' in form}<Notice tone="success"><p>{t('admin.forms.saved')}</p></Notice
    >{/if}
  {#if editing && !removed}
    <Actions>
      <Button variant="link" form="field-editor" name="leave" value="inventory"
        >{t('admin.forms.title')}</Button
      >
      {#if data.submissionCount !== null}<Button
          variant="link"
          form="field-editor"
          name="leave"
          value="submissions">{t('admin.forms.submissions')} ({data.submissionCount})</Button
        >{/if}
      {#if data.mail}<Button variant="link" form="field-editor" name="leave" value="mail"
          >{t('admin.forms.messagesAndConfirmation')}</Button
        >{/if}
      <Button variant="link" form="field-editor" name="leave" value="settings"
        >{t('admin.forms.settings')}</Button
      >
    </Actions>
  {:else if !removed && !reorder}
    {#if data.submissionCount !== null}<p>
        <a href="/admin/{data.tenant.slug}/forms/{definition.id}/submissions"
          >{t('admin.forms.submissions')} ({data.submissionCount})</a
        >
      </p>{/if}
    <SubNav
      label={t('admin.forms.sections')}
      items={[
        { href: '#form-fields', label: t('admin.forms.fields') },
        ...(data.mail
          ? [{ href: '#form-notifications', label: t('admin.forms.messagesAndConfirmation') }]
          : []),
        { href: '#form-settings', label: t('admin.forms.settings') },
      ]}
    />
  {/if}
  <Section id="form-fields" title={t('admin.forms.fields')} locale={data.locale}>
    <div class="builder">
      {#if removed}
        <div id="edit-field">
          <FieldEditor
            form={definition}
            index={definition.fields.length}
            locale={data.locale}
            fallback={data.tenant.defaultLocale}
            locales={data.tenant.locales}
            version={data.definition.version}
            type={removed}
            {draft}
            {previewLocale}
            removed
          />
        </div>
      {:else}<div>
          <Definition
            form={definition}
            version={data.definition.version}
            locale={data.locale}
            fallback={data.tenant.defaultLocale}
            locales={data.tenant.locales}
            {selected}
            newType={selected ? null : page.url.searchParams.get('newField')}
            {draft}
            {previewLocale}
            {reorder}
            moved={page.url.searchParams.get('moved')}
            {moveError}
            editable={allowed('content:publish')}
          />
        </div>{/if}
      {#if rendered && !removed}
        <section class="builder-preview" aria-labelledby="public-form-preview">
          <h3 id="public-form-preview">{t('admin.forms.publicPreview')}</h3>
          {#if data.tenant.locales.length > 1}
            <form method="get" action="#public-form-preview" class="ui-fields">
              {#if selected}<input type="hidden" name="field" value={selected} />{/if}
              {#if reorder}<input type="hidden" name="reorder" value="1" />{/if}
              <Field
                id="form-preview-language"
                label={t('admin.forms.previewLanguage')}
                locale={data.locale}
              >
                {#snippet control(attrs)}
                  <select
                    {...attrs}
                    name="previewLocale"
                    form={editing ? 'field-editor' : undefined}
                  >
                    {#each data.tenant.locales as locale (locale)}
                      <option
                        value={locale}
                        selected={locale === (draft?.values.previewLocale ?? previewLocale)}
                        >{locale}</option
                      >
                    {/each}
                  </select>
                {/snippet}
              </Field>
              <Actions
                ><Button
                  variant="secondary"
                  form={editing ? 'field-editor' : undefined}
                  name={editing ? 'leave' : undefined}
                  value={editing ? 'preview' : undefined}>{t('admin.forms.showPreview')}</Button
                ></Actions
              >
            </form>
          {/if}
          <div lang={previewLocale}>
            <Form
              form={rendered}
              variant="default"
              width="content"
              model={{ locale: previewLocale, copy: blockCopy(previewLocale) }}
              state={null}
              preview={ui(previewLocale)('admin.forms.previewOnly')}
            />
          </div>
        </section>
      {/if}
    </div>
  </Section>
  {#if !editing && !removed && !reorder}
    {#if data.mail}
      <Section
        id="form-notifications"
        title={t('admin.forms.messagesAndConfirmation')}
        locale={data.locale}
      >
        <Mail
          form={definition}
          state={data.mail}
          locale={data.locale}
          locales={data.tenant.locales}
          fallback={data.tenant.defaultLocale}
          editable={allowed('mailing:send')}
        />
      </Section>
    {/if}
    <Section id="form-settings" title={t('admin.forms.settings')} locale={data.locale}>
      <Settings
        form={definition}
        version={data.definition.version}
        locale={data.locale}
        editable={allowed('content:publish')}
      />
      {#if data.feeds}<Feeds
          form={definition}
          state={data.feeds.state}
          availability={data.feeds.availability}
          connections={data.connections}
          locale={data.locale}
          editable={allowed('connections:configure')}
        />{/if}
    </Section>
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
            ? `?/preview&mailAction=${sampledAction.id}#form-mail-preview`
            : '?/preview'}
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
                formaction={`?/sendTest&mailAction=${sampledAction.id}#form-mail-preview`}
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
  .builder {
    display: grid;
    gap: var(--space-5);
  }
  .builder > * {
    min-inline-size: 0;
  }
  .builder-preview {
    display: grid;
    align-content: start;
    gap: var(--space-4);
  }
  @media (min-width: 76rem) {
    .builder {
      grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    }
  }
</style>
