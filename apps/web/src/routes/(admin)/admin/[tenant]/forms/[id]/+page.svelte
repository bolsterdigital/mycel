<!-- Complete native form administration uses the same registry boundaries as every front. -->
<script lang="ts">
  import '#lib/admin/forms/navigation.css';
  import { page } from '$app/state';
  import { formDefinitionName } from '@mycel/core';
  import {
    Actions,
    Button,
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
<main class="page admin form-workspace">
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
        { href: '#form-fields', current: true, label: t('admin.forms.fields') },
        {
          href:
            page.url.pathname +
            '/settings/confirmations?previewLocale=' +
            encodeURIComponent(previewLocale),
          label: t('admin.forms.settings'),
        },
        { href: '#form-settings', label: t('admin.forms.general') },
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
    <Section id="form-settings" title={t('admin.forms.general')} locale={data.locale}>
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
  {/if}
</main>

<style>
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
