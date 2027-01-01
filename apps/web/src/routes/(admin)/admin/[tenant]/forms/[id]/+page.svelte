<!-- Complete native form administration uses the same registry boundaries as every front. -->
<script lang="ts">
  import '#lib/admin/forms/navigation.css';
  import { page } from '$app/state';
  import { formDefinitionName } from '@mycel/core';
  import {
    Actions,
    Button,
    LocaleSwitch,
    Notice,
    PageHeader,
    Section,
    SubNav,
  } from '#lib/admin/ui/index.js';
  import AdminScript from '#lib/admin/trusted/AdminScript.svelte';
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
  const draft = $derived(form && 'draft' in form ? form.draft : undefined);
  // An open field posts the language it was previewed in, also after a switch without a reload.
  const previewLocale = $derived.by(() => {
    const shown = draft?.values.currentPreview ?? page.url.searchParams.get('previewLocale');
    return data.tenant.locales.find((locale) => locale === shown) ?? data.contentLocale;
  });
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
  ><AdminScript src="/_admin/form-preview.js" /></svelte:head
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
            campaign={data.definition.campaignId !== null}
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
      {#if !removed}
        <section class="builder-preview" aria-labelledby="public-form-preview">
          <div class="builder-preview-head">
            <h3 id="public-form-preview">{t('admin.forms.publicPreview')}</h3>
            {#if data.tenant.locales.length > 1}
              <!-- With a field open the choice is one of its destinations, so the draft comes first. -->
              <form method="get" action="#public-form-preview">
                {#if reorder}<input type="hidden" name="reorder" value="1" />{/if}
                <LocaleSwitch
                  label={t('admin.forms.previewLanguage')}
                  locale={data.locale}
                  locales={data.tenant.locales.map((locale) => ({
                    locale,
                    state: 'ok',
                    current: locale === previewLocale,
                  }))}
                  name={editing ? 'leave' : 'previewLocale'}
                  prefix={editing ? 'preview:' : ''}
                  form={editing ? 'field-editor' : undefined}
                />
              </form>
            {/if}
          </div>
          <p class="ui-hint">{t('admin.forms.previewOnly')}</p>
          <iframe
            src="/admin/{data.tenant.slug}/preview/form/{definition.id}?locale={previewLocale}"
            title={t('admin.forms.publicPreview')}
            data-form-preview
          ></iframe>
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
          refused={form && 'error' in form && form.action === 'feed' ? form.id : undefined}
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
    gap: var(--space-1);
  }
  .builder-preview-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0 var(--space-2);
  }
  .builder-preview-head > h3 {
    margin: 0;
  }
  /* As tall as the form with form-preview.js; without it the form scrolls in here. */
  .builder-preview > iframe {
    inline-size: 100%;
    block-size: 32rem;
    border: var(--border-width) solid var(--color-border);
    border-radius: var(--radius);
  }
  @media (min-width: 76rem) {
    .builder {
      grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    }
  }
</style>
