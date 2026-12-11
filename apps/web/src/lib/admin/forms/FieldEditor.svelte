<!-- The chosen type controls which native settings can be edited. The stored identity stays
     read-only because submissions, conditions and integrations keep using it. -->
<script lang="ts">
  import { pickAny, type FormDefinition, type FormField } from '@mycel/core';
  import { Actions, Button, Checkbox, Choices, Field } from '../ui/index.js';
  import { ui } from '../../../i18n/index.js';
  import Condition from './Condition.svelte';
  import CopyFields from './CopyFields.svelte';
  import OptionRows from './OptionRows.svelte';
  import type { OptionRow } from './field-types.js';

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
  }: {
    field?: FormField;
    form: FormDefinition;
    index: number;
    locale: string;
    fallback: string;
    locales: readonly string[];
    version: string;
    type: FormField['type'];
    draft?: { field: FormField; rows: OptionRow[]; version: string };
  } = $props();

  const t = $derived(ui(locale));
  const value = $derived(draft?.field ?? field);
  const key = $derived(field?.id ?? field?.name ?? '');
  const actionQuery = $derived(key ? `field=${encodeURIComponent(key)}` : `newField=${type}`);
  const prefix = 'edit';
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

<form method="post" action="?/definition&{actionQuery}#edit-field" class="ui-fields">
  <input type="hidden" name="version" value={draft?.version ?? version} />
  <input type="hidden" name="fieldId" value={key} />
  <input type="hidden" name="type" value={type} />
  <!-- Enter in a text input saves the field. Row buttons only act when explicitly pressed. -->
  <button type="submit" name="command" value="field" hidden data-default-submit
    >{t('admin.forms.save')}</button
  >
  <CopyFields
    id="{prefix}-label"
    prefix="label"
    label={t('admin.forms.label')}
    {locale}
    {locales}
    value={value?.label}
    requiredLocale={field ? undefined : fallback}
  />
  {#if type !== 'hidden'}
    <CopyFields
      id="{prefix}-help"
      prefix="help"
      label={t('admin.forms.help')}
      {locale}
      {locales}
      value={value?.help}
    />
    <input type="hidden" name="requiredControl" value="1" />
    <Checkbox
      id="{prefix}-required"
      name="required"
      label={t('admin.forms.required')}
      checked={value?.required}
    />
  {/if}

  {#if short}
    <Field id="{prefix}-layout" label={t('admin.forms.layout')} {locale}>
      {#snippet control(attrs)}
        <select {...attrs} name="layout">
          {#each ['', 'half', 'compact'] as layout (layout)}
            <option
              value={layout}
              selected={layout === ((value && 'layout' in value && value.layout) || '')}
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
      type="number"
      step={limit === 'maxLength' ? '1' : 'any'}
      label={t(`admin.forms.option.${limit}`)}
      {locale}
      value={limitValue(value, limit)}
    />
  {/each}

  {#if type === 'amount'}
    <Field
      id="{prefix}-presets"
      name="presets"
      label={t('admin.forms.presets')}
      hint={t('admin.forms.presets.hint')}
      {locale}
      value={value?.type === 'amount' ? value.presets?.join(', ') : undefined}
    />
    <Checkbox
      id="{prefix}-custom"
      name="custom"
      label={t('admin.forms.custom')}
      checked={value?.type !== 'amount' || value.custom !== false}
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
        selected={value?.type === 'amount' ? (value.intervals ?? ['once']) : ['once']}
      />
    {/if}
  {/if}

  {#if type === 'choice' || type === 'multiple-choice'}
    <OptionRows {rows} {locale} {locales} optionAction="?/options&{actionQuery}#edit-field" />
  {/if}

  {#if type === 'hidden'}
    <Field
      id="{prefix}-hidden"
      name="hiddenValue"
      label={t('admin.forms.hiddenValue')}
      {locale}
      value={value?.type === 'hidden' ? value.value : ''}
    />
  {/if}

  <details open={!!(value?.activeWhen || value?.requiredWhen)}>
    <summary>{t('admin.forms.conditions')}</summary>
    <Condition
      scope={prefix}
      prefix="active"
      label={t('admin.forms.active')}
      {locale}
      {fallback}
      fields={form.fields.slice(0, index)}
      value={value?.activeWhen}
    />
    <Condition
      scope={prefix}
      prefix="requiredWhen"
      label={t('admin.forms.requiredWhen')}
      {locale}
      {fallback}
      fields={form.fields.slice(0, index)}
      value={value?.requiredWhen}
    />
    <Field id="{prefix}-policy" label={t('admin.forms.inactivePolicy')} {locale}>
      {#snippet control(attrs)}
        <select {...attrs} name="inactivePolicy">
          <option
            value={value?.inactivePolicy === 'discard' ? 'discard' : ''}
            selected={value?.inactivePolicy !== 'reject'}
          >
            {t('admin.forms.discard')}
          </option>
          <option value="reject" selected={value?.inactivePolicy === 'reject'}
            >{t('admin.forms.reject')}</option
          >
        </select>
      {/snippet}
    </Field>
  </details>
  {#if field}
    <details>
      <summary>{t('admin.forms.advanced')}</summary>
      <dl>
        <dt>{t('admin.forms.id')}</dt>
        <dd>{key}</dd>
        <dt>{t('admin.forms.name')}</dt>
        <dd>{field.name}</dd>
      </dl>
      {#if 'options' in field}
        <p>{t('admin.forms.optionValues')}</p>
        <dl>
          {#each field.options as option (option.value)}
            <dt>{pickAny(option.label, locale, fallback) ?? option.value}</dt>
            <dd>{option.value}</dd>
          {/each}
        </dl>
      {/if}
    </details>
  {/if}
  <Actions>
    <Button name="command" value="field">{t('admin.forms.save')}</Button>
    <Button variant="link" href="?#form-fields">{t('admin.forms.cancelEdit')}</Button>
  </Actions>
</form>

<style>
  dd {
    overflow-wrap: anywhere;
  }
</style>
