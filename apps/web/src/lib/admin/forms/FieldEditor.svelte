<!-- The chosen type controls which native settings can be edited. The stored identity stays
     read-only because submissions, conditions and integrations keep using it. -->
<script lang="ts">
  import { page } from '$app/state';
  import { pickAny, translate, type FormDefinition, type FormField } from '@mycel/core';
  import { Actions, Button, Checkbox, Choices, Field, Fold } from '../ui/index.js';
  import { ui } from '../../../i18n/index.js';
  import AdminScript from '../trusted/AdminScript.svelte';
  import FieldHelp from './FieldHelp.svelte';
  import Condition from './Condition.svelte';
  import CopyFields from './CopyFields.svelte';
  import OptionRows from './OptionRows.svelte';
  import { conditionText } from './field-list.js';
  import type { FieldDraft } from './field-types.js';

  let {
    field,
    form,
    index,
    locale,
    fallback,
    locales,
    version,
    type,
    draft,
    previewLocale,
    removed = false,
  }: {
    field?: FormField;
    form: FormDefinition;
    index: number;
    locale: string;
    fallback: string;
    locales: readonly string[];
    version: string;
    type: FormField['type'];
    draft?: FieldDraft | undefined;
    previewLocale: string;
    removed?: boolean;
  } = $props();

  const t = $derived(ui(locale));
  const value = $derived(field);
  const posted = $derived(draft?.values);
  function copy(prefix: string, stored?: Record<string, string>) {
    return posted
      ? Object.fromEntries(locales.map((lang) => [lang, posted?.[prefix + '.' + lang] ?? '']))
      : stored;
  }
  const key = $derived(field?.id ?? field?.name ?? posted?.fieldId ?? '');
  const actionQuery = $derived(
    (key ? `field=${encodeURIComponent(key)}` : `newField=${type}`) +
      '&previewLocale=' +
      encodeURIComponent(previewLocale)
  );
  const groups = $derived(posted?.groups ?? page.url.searchParams.get('groups'));
  const prefix = 'edit';
  /** Both conditions in words. A posted one is not stored yet: its fold stands open. */
  const unsaved = $derived(!!(posted?.['active.mode'] || posted?.['requiredWhen.mode']));
  const conditions = $derived(
    [
      { heading: 'admin.forms.active', when: value?.activeWhen } as const,
      { heading: 'admin.forms.requiredWhen', when: value?.requiredWhen } as const,
    ]
      .flatMap(({ heading, when }) =>
        when && !posted
          ? `${t(heading)}: ${conditionText(when, { fields: form.fields, t, locale, fallback })}`
          : []
      )
      .join(' · ') || t('admin.forms.conditions.none')
  );
  const nameFields = $derived(form.fields.slice(0, index).filter((item) => item.type === 'text'));
  /** The words Mycel proposes for the box about a name, in the languages it has them in. */
  const proposed = $derived(
    type === 'name-consent' && !field
      ? Object.fromEntries(
          locales
            .filter((lang) => /^(nl|en)(-|$)/.test(lang))
            .map((lang) => [
              lang,
              translate(
                lang,
                form.kind === 'donation'
                  ? 'forms.default.nameConsentGift'
                  : 'forms.default.nameConsent'
              ),
            ])
        )
      : undefined
  );
  const short = $derived(type === 'text' || type === 'phone' || type === 'url' || type === 'email');
  const limits = $derived(
    type === 'number' || type === 'amount'
      ? (['min', 'max'] as const)
      : type === 'text' || type === 'textarea'
        ? (['maxLength'] as const)
        : []
  );
  function limitValue(field: FormField | undefined, limit: 'min' | 'max' | 'maxLength') {
    if (limit === 'maxLength') return field && 'maxLength' in field ? field.maxLength : undefined;
    return field && 'min' in field ? field[limit] : undefined;
  }
  const rows = $derived(
    draft?.rows ??
      (field && 'options' in field
        ? field.options.map((option, index) => ({ origin: String(index), label: option.label }))
        : [{ origin: '', label: {} }])
  );
</script>

<svelte:head><AdminScript src="/_admin/unsaved.js" /></svelte:head>
<form
  id="field-editor"
  data-unsaved
  data-dirty={draft ? 'true' : undefined}
  method="post"
  action="?/field&{actionQuery}#field-response"
  class="ui-fields"
  novalidate
>
  <input type="hidden" name="version" value={posted?.version ?? version} />
  <input type="hidden" name="fieldId" value={key} />
  <input type="hidden" name="type" value={type} />
  <input type="hidden" name="currentPreview" value={posted?.currentPreview ?? previewLocale} />
  {#if removed}
    <!-- Enter in a draft control keeps the draft. Only the visible button discards it. -->
    <button hidden name="decision" value="stay">{t('admin.forms.stay')}</button>
  {:else if draft?.destination}
    <input type="hidden" name="pending" value={draft.destination} />
    <div id="field-response" tabindex="-1">
      <p>
        {t('admin.forms.unsaved')}: {copy('label', field?.label)?.[locale] ||
          field?.name ||
          t(`admin.forms.option.${type}`)}
      </p>
      <Actions>
        <Button name="decision" value="save">{t('admin.forms.continue')}</Button>
        <Button
          variant="secondary"
          name="decision"
          value="stay"
          formaction="?/field&{actionQuery}#edit-label-{locales.includes(locale)
            ? locale
            : fallback}">{t('admin.forms.stay')}</Button
        >
        <Button variant="danger" name="decision" value="discard"
          >{t('admin.forms.discardDraft')}</Button
        >
      </Actions>
    </div>
  {:else if !draft?.failed}<div id="field-response" tabindex="-1"></div>{/if}
  {#if !removed && !draft?.destination}
    <!-- Enter in a text box saves the field, never an intervening suggestion command. -->
    <button hidden type="submit">{t('admin.forms.save')}</button>
  {/if}
  <CopyFields
    id="{prefix}-label"
    prefix="label"
    label={t('admin.forms.label')}
    {locale}
    {locales}
    value={copy('label', value?.label ?? proposed)}
    requiredLocale={field || removed ? undefined : fallback}
    editable={!removed}
    multiline={removed}
  />
  {#if type !== 'hidden'}
    {#if removed}
      <CopyFields
        id="{prefix}-help"
        prefix="help"
        label={t('admin.forms.help')}
        {locale}
        {locales}
        value={copy('help', value?.help)}
        editable={!removed}
        multiline={removed}
      />
    {:else}
      <FieldHelp
        {locale}
        {locales}
        {fallback}
        {posted}
        stored={value?.help}
        url={type === 'url'}
        action={`?/field&${actionQuery}`}
      />
    {/if}
    {#if type !== 'name-consent'}
      <input type="hidden" name="requiredControl" value="1" />
      <Checkbox
        id="{prefix}-required"
        name="required"
        label={t('admin.forms.required')}
        checked={posted ? posted.required === 'on' : value?.required}
      />
    {/if}
  {/if}

  {#if type === 'name-consent'}
    {@const chosen = posted?.nameFieldId ?? (value?.type === type ? value.nameFieldId : '')}
    <Field
      id="{prefix}-name-field"
      label={t('admin.forms.nameField')}
      hint={t('admin.forms.nameField.hint')}
      {locale}
    >
      {#snippet control(attrs)}
        <select {...attrs} name="nameFieldId">
          {#each nameFields as item (item.name)}
            {@const id = item.id ?? item.name}
            <option value={id} selected={id === chosen}
              >{pickAny(item.label, locale, fallback) ?? item.name}</option
            >
          {/each}
        </select>
      {/snippet}
    </Field>
  {/if}

  {#if short}
    <Field id="{prefix}-layout" label={t('admin.forms.layout')} size="s" {locale}>
      {#snippet control(attrs)}
        <select {...attrs} name="layout">
          {#each ['', 'half', 'compact'] as layout (layout)}
            <option
              value={layout}
              selected={layout ===
                (posted?.layout ?? ((value && 'layout' in value && value.layout) || ''))}
            >
              {t(`admin.forms.layout.${layout || 'full'}` as 'admin.forms.layout.full')}
            </option>
          {/each}
        </select>
      {/snippet}
    </Field>
  {/if}

  {#each limits as limit (limit)}
    <Field
      id="{prefix}-{limit}"
      name={limit}
      size={limit === 'maxLength' ? 's' : 'xs'}
      error={limit === 'maxLength' && draft?.failed && draft.invalidLength
        ? t('admin.forms.lengthError')
        : undefined}
      type="number"
      step={limit === 'maxLength' ? '1' : 'any'}
      label={t(`admin.forms.option.${limit}`)}
      {locale}
      value={posted?.[limit] ?? limitValue(value, limit)}
      readonly={removed}
    />
  {/each}

  {#if type === 'amount'}
    <Field
      id="{prefix}-presets"
      name="presets"
      label={t('admin.forms.presets')}
      hint={t('admin.forms.presets.hint')}
      {locale}
      value={posted?.presets ?? (value?.type === 'amount' ? value.presets?.join(', ') : undefined)}
      readonly={removed}
    />
    <Checkbox
      id="{prefix}-custom"
      name="custom"
      label={t('admin.forms.custom')}
      checked={posted ? posted.custom === 'on' : value?.type !== 'amount' || value.custom !== false}
    />
    {#if form.kind === 'donation'}
      <Choices
        id="{prefix}-intervals"
        name="intervals"
        type="checkbox"
        legend={t('admin.forms.intervals')}
        hint={t('admin.forms.intervals.hint')}
        {locale}
        options={(['once', 'month', 'year'] as const).map((value) => ({
          value,
          label: t(`admin.forms.intervals.${value}`),
        }))}
        selected={draft
          ? draft.intervals
          : value?.type === 'amount'
            ? (value.intervals ?? ['once'])
            : ['once']}
      />
    {/if}
  {/if}

  {#if type === 'choice' || type === 'multiple-choice'}
    <OptionRows
      {rows}
      {locale}
      {locales}
      optionAction={removed ? undefined : `?/field&${actionQuery}#field-response`}
    />
  {/if}

  {#if type === 'hidden'}
    <Field
      id="{prefix}-hidden"
      name="hiddenValue"
      label={t('admin.forms.hiddenValue')}
      {locale}
      value={posted ? posted.hiddenValue : value?.type === 'hidden' ? value.value : ''}
      readonly={removed}
    />
  {/if}

  <Fold
    data-field-group="conditions"
    label={t('admin.forms.conditions')}
    current={unsaved ? undefined : conditions}
    open={unsaved || groups?.includes('conditions')}
  >
    <Condition
      scope={prefix}
      {posted}
      prefix="active"
      label={t('admin.forms.active')}
      {locale}
      {fallback}
      fields={form.fields.slice(0, index)}
      value={value?.activeWhen}
    />
    {#if type !== 'name-consent'}
      <Condition
        scope={prefix}
        {posted}
        prefix="requiredWhen"
        label={t('admin.forms.requiredWhen')}
        {locale}
        {fallback}
        fields={form.fields.slice(0, index)}
        value={value?.requiredWhen}
      />
    {/if}
    <Field id="{prefix}-policy" label={t('admin.forms.inactivePolicy')} {locale}>
      {#snippet control(attrs)}
        <select {...attrs} name="inactivePolicy">
          <option
            value={(posted?.inactivePolicy ?? value?.inactivePolicy) === 'discard' ? 'discard' : ''}
            selected={(posted?.inactivePolicy ?? value?.inactivePolicy) !== 'reject'}
          >
            {t('admin.forms.discard')}
          </option>
          <option
            value="reject"
            selected={(posted?.inactivePolicy ?? value?.inactivePolicy) === 'reject'}
            >{t('admin.forms.reject')}</option
          >
        </select>
      {/snippet}
    </Field>
  </Fold>
  {#if field || removed}
    <Fold
      data-field-group="advanced"
      label={t('admin.forms.details')}
      current={`${t('admin.forms.id')}: ${key}`}
      open={groups?.includes('advanced')}
    >
      <dl>
        <dt>{t('admin.forms.id')}</dt>
        <dd>{key}</dd>
        {#if field}
          <dt>{t('admin.forms.name')}</dt>
          <dd>{field.name}</dd>
        {/if}
      </dl>
      {#if field && 'options' in field}
        <p>{t('admin.forms.optionValues')}</p>
        <dl>
          {#each field.options as option (option.value)}
            <dt>{pickAny(option.label, locale, fallback) ?? option.value}</dt>
            <dd>{option.value}</dd>
          {/each}
        </dl>
      {/if}
    </Fold>
  {/if}
  <Actions>
    {#if removed}
      <Button variant="danger" name="decision" value="discard">
        {t('admin.forms.removedDraft.discard')}
      </Button>
    {:else}
      <Button name="command" value="field">{t('admin.forms.save')}</Button>
      <Button variant="link" name="leave" value="close" formnovalidate
        >{t('admin.forms.cancelEdit')}</Button
      >
    {/if}
  </Actions>
</form>

<style>
  dd {
    overflow-wrap: anywhere;
  }
</style>
