<!-- Complete native form administration uses the same registry boundaries as every front. -->
<script lang="ts">
  import '#lib/admin/forms/navigation.css';
  import { page } from '$app/state';
  import { formDefinitionName } from '@mycel/core';
  import {
    LocaleSwitch,
    Notice,
    PageHeader,
    PanelPage,
    Section,
    SubNav,
  } from '#lib/admin/ui/index.js';
  import AdminScript from '#lib/admin/trusted/AdminScript.svelte';
  import Definition from '#lib/admin/forms/Definition.svelte';
  import FieldEditor from '#lib/admin/forms/FieldEditor.svelte';
  import { fieldKey } from '#lib/admin/forms/field-list.js';
  import { availableTypes, fieldTypes } from '#lib/admin/forms/field-types.js';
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
  const editable = $derived(allowed('content:publish'));
  const available = $derived(availableTypes(definition, data.definition.campaignId !== null));
  const removed = $derived(
    draft?.values.fieldId &&
      !definition.fields.some((field) => fieldKey(field) === draft.values.fieldId)
      ? fieldTypes.find((type) => type === draft.values.type)
      : undefined
  );
  const index = $derived(definition.fields.findIndex((field) => fieldKey(field) === selected));
  const wanted = $derived(
    editable && !selected && definition.fields.length < 64
      ? available.find((type) => type === page.url.searchParams.get('newField'))
      : undefined
  );
  /** That box is about a name, so a text field to ask for it comes first. */
  const nameMissing = $derived(
    wanted === 'name-consent' && !definition.fields.some((field) => field.type === 'text')
  );
  /** What the panel holds: a stored field, a new one, or the draft of one that is gone. */
  const open = $derived.by(() => {
    if (removed) return { type: removed, index: definition.fields.length };
    const field = editable ? definition.fields[index] : undefined;
    if (field) return { field, type: field.type, index };
    if (wanted && !nameMissing) return { type: wanted, index: definition.fields.length };
    return undefined;
  });
  const editing = $derived(!!open && !removed);
  const site = $derived(`/admin/${data.tenant.slug}`);
  const framed = $derived(`${site}/preview/form/${definition.id}`);
  const reorder = $derived(editable && !open && page.url.searchParams.get('reorder') === '1');
  const moveError = $derived(reorder && form && 'error' in form ? refusalCopy(t, form) : null);
</script>

<svelte:head
  ><title>{t('admin.forms.title')} · {title}</title>{#if !open}<AdminScript
      src="/_admin/form-preview.js"
    />{/if}</svelte:head
>
<PanelPage class="form-workspace" panel={open ? panel : undefined}>
  <!-- Enter in the panel saves: a browser takes the first submit button of the form in the document,
       and the rows of the list, which post it too, stand before the panel. -->
  {#if editing}<button hidden form="field-editor" name="command" value="field" data-default-submit
      >{t('admin.forms.save')}</button
    >{/if}
  <PageHeader
    {title}
    locale={data.locale}
    breadcrumb={[{ label: t('admin.forms.title'), href: `${site}/forms` }, { label: title }]}
  />
  {#if !open && form && 'error' in form && form.action !== 'sendTest' && !moveError}{@render problem()}
  {:else if form && 'done' in form}<Notice tone="success"><p>{t('admin.forms.saved')}</p></Notice
    >{/if}
  {#if !reorder}
    {#if data.submissionCount !== null}<p>
        <a href="{site}/forms/{definition.id}/submissions"
          >{t('admin.forms.submissions')} ({data.submissionCount})</a
        >
      </p>{/if}
    <SubNav
      label={t('admin.forms.sections')}
      draftForm={editing ? 'field-editor' : undefined}
      items={[
        { href: '#form-fields', current: true, leave: 'fields', label: t('admin.forms.fields') },
        {
          href:
            page.url.pathname +
            '/settings/confirmations?previewLocale=' +
            encodeURIComponent(previewLocale),
          leave: 'settings',
          label: t('admin.forms.settings'),
        },
        {
          href: removed ? page.url.pathname + '#form-settings' : '#form-settings',
          leave: 'general',
          label: t('admin.forms.general'),
        },
      ]}
    />
  {/if}
  <Section id="form-fields" title={t('admin.forms.fields')} locale={data.locale}>
    <div class="builder" class:alone={!!open}>
      <div>
        <Definition
          form={definition}
          version={data.definition.version}
          {available}
          locale={data.locale}
          fallback={data.tenant.defaultLocale}
          locales={data.tenant.locales}
          selected={editing ? selected : null}
          {editing}
          {nameMissing}
          {previewLocale}
          {reorder}
          moved={page.url.searchParams.get('moved')}
          {moveError}
          {editable}
        />
      </div>
      {#if !open}
        <section class="builder-preview" aria-labelledby="public-form-preview">
          <div class="builder-preview-head">
            <h3 id="public-form-preview">{t('admin.forms.publicPreview')}</h3>
            {#if data.tenant.locales.length > 1}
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
                  name="previewLocale"
                />
              </form>
            {/if}
          </div>
          <p class="ui-hint">{t('admin.forms.previewOnly')}</p>
          <iframe
            src="{framed}?locale={previewLocale}"
            title={t('admin.forms.publicPreview')}
            data-form-preview
          ></iframe>
        </section>
      {/if}
    </div>
  </Section>
  {#if !open && !reorder}
    <Section id="form-settings" title={t('admin.forms.general')} locale={data.locale}>
      <Settings
        form={definition}
        version={data.definition.version}
        locale={data.locale}
        {editable}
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
</PanelPage>

{#snippet problem()}
  {#if form && 'error' in form}
    <Notice tone="error" title={t('error.summary.title')}
      ><p>
        {#if draft?.invalidLength && form.error !== 'admin.forms.conflict'}<a href="#edit-maxLength"
            >{t('admin.forms.lengthError')}</a
          >{:else}{refusalCopy(t, form)}{/if}
      </p></Notice
    >
  {/if}
{/snippet}

{#snippet gone()}
  <Notice tone="error" title={t('admin.forms.removedDraft.title')}>
    <p>{t('admin.forms.removedDraft.help')}</p>
  </Notice>
{/snippet}

{#snippet panel()}
  {#if open}
    <FieldEditor
      form={definition}
      field={open.field}
      index={open.index}
      type={open.type}
      locale={data.locale}
      fallback={data.tenant.defaultLocale}
      locales={data.tenant.locales}
      version={data.definition.version}
      {draft}
      {previewLocale}
      removed={!!removed}
      preview={removed
        ? undefined
        : `${framed}?${open.field ? 'field' : 'newField'}=${encodeURIComponent(
            open.field ? fieldKey(open.field) : open.type
          )}`}
      problem={removed ? gone : draft?.failed ? problem : undefined}
    />
  {/if}
{/snippet}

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
    .builder:not(.alone) {
      grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    }
  }
</style>
