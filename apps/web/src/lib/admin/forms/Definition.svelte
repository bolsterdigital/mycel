<!-- Native per-field saves retain stable ids and all untouched locales. Shared controls own layout. -->
<script lang="ts">
  import '#lib/admin/navigation/menu-list.css';
  import { pickAny, type FormDefinition, type FormField } from '@mycel/core';
  import { Actions, Badge, Button, Checkbox, Choices, ConfirmAction, Field } from '../ui/index.js';
  import { ui } from '../../../i18n/index.js';
  import Condition from './Condition.svelte';
  import CopyFields from './CopyFields.svelte';
  let {
    form,
    version,
    locale,
    editable,
    fallback,
    selected,
  }: {
    form: FormDefinition;
    version: string;
    locale: string;
    editable: boolean;
    fallback: string;
    selected: string | null;
  } = $props();
  const t = $derived(ui(locale));
</script>

<form id="field-list-steps" method="post" action="?/definition">
  <input type="hidden" name="version" value={version} />
</form>
<ol class="ui-menu-list">
  {#each form.fields as field, index (field.id ?? field.name)}
    {@const key = field.id ?? field.name}
    {@const label = pickAny(field.label, locale, fallback) ?? field.name}
    {@const canCopy =
      field.type !== 'email' &&
      field.type !== 'consent' &&
      !(field.type === 'amount' && form.kind === 'donation')}
    {@const canRemove =
      field.type !== 'email' &&
      !(field.type === 'consent' && form.kind === 'signup') &&
      !(field.type === 'amount' && form.kind === 'donation')}
    <li>
      <div class="ui-menu-item">
        <p class="ui-menu-item-label">{label}</p>
        <p class="ui-menu-item-facts">
          {t(`admin.forms.option.${field.type}`)}
          {#if field.required}<Badge>{t('admin.forms.required')}</Badge>{/if}
          {#if field.activeWhen || field.requiredWhen}<Badge>{t('admin.forms.conditional')}</Badge
            >{/if}
        </p>
        {#if editable}
          <Actions>
            <Button
              variant="link"
              href="?field={key}#edit-field"
              aria-label="{t('admin.forms.editField')}: {label}"
              >{t('admin.forms.editField')}</Button
            >
            {#if canCopy}{@render step('duplicate', key, label)}{/if}
            {#if index > 0}{@render step('up', key, label)}{/if}
            {#if index < form.fields.length - 1}{@render step('down', key, label)}{/if}
            {#if canRemove}
              <ConfirmAction
                variant="link"
                label={t('admin.forms.remove')}
                question={t('admin.forms.removeField.question')}
                confirm={t('admin.forms.removeField.confirm')}
                name={label}
                form="field-list-steps"
                field={{ name: 'step', value: `remove:${key}` }}
              />
            {/if}
          </Actions>
          {#if selected === key}
            <div id="edit-field">{@render edit(field, index)}</div>
          {/if}
        {/if}
      </div>
    </li>
  {/each}
</ol>
{#if editable}
  <details>
    <summary>{t('admin.forms.newField')}</summary>{@render edit(undefined, form.fields.length)}
  </details>
{/if}

{#snippet step(command: 'duplicate' | 'up' | 'down', key: string, label: string)}
  <Button
    variant="secondary"
    form="field-list-steps"
    name="step"
    value="{command}:{key}"
    aria-label="{t(`admin.forms.${command}`)}: {label}">{t(`admin.forms.${command}`)}</Button
  >
{/snippet}

{#snippet edit(field: FormField | undefined, index: number)}
  {@const key = field?.id ?? field?.name ?? 'new'}
  <form
    method="post"
    action={field ? `?/definition&field=${key}#edit-field` : '?/definition'}
    class="ui-fields"
  >
    <input type="hidden" name="version" value={version} /><input
      type="hidden"
      name="fieldId"
      value={field ? key : ''}
    />
    <Field
      id="{key}-id"
      name="id"
      label={t('admin.forms.id')}
      {locale}
      value={key === 'new' ? '' : key}
      readonly={!!field}
      required
    />
    <Field
      id="{key}-name"
      name="name"
      label={t('admin.forms.name')}
      {locale}
      value={field?.name ?? ''}
      required
    />
    <Field id="{key}-type" label={t('admin.forms.type')} {locale}
      >{#snippet control(a)}<select {...a} name="type"
          >{#each ['text', 'textarea', 'email', 'phone', 'url', 'number', 'amount', 'date', 'choice', 'multiple-choice', 'checkbox', 'consent', 'hidden'] as type}<option
              value={type}
              selected={type === field?.type}
              >{t(`admin.forms.option.${type}` as 'admin.forms.option.text')}</option
            >{/each}</select
        >{/snippet}</Field
    >
    {#each ['min', 'max', 'maxLength'] as limit}
      <Field
        id="{key}-{limit}"
        name={limit}
        type="number"
        label={t(`admin.forms.option.${limit}` as 'admin.forms.option.min')}
        {locale}
        value={field && limit in field
          ? ((field[limit as keyof typeof field] as string) ?? '')
          : ''}
      />
    {/each}
    <Field
      id="{key}-presets"
      name="presets"
      label={t('admin.forms.presets')}
      hint={t('admin.forms.presets.hint')}
      {locale}
      value={field?.type === 'amount' && field.presets ? field.presets.join(', ') : ''}
    />
    <Checkbox
      id="{key}-custom"
      name="custom"
      label={t('admin.forms.custom')}
      checked={field?.type === 'amount' ? field.custom !== false : true}
    />
    <Choices
      id="{key}-intervals"
      name="intervals"
      type="checkbox"
      legend={t('admin.forms.intervals')}
      hint={t('admin.forms.intervals.hint')}
      {locale}
      options={(['once', 'month', 'year'] as const).map((value) => ({
        value,
        label: t(`admin.forms.intervals.${value}`),
      }))}
      selected={field?.type === 'amount' && field.intervals ? field.intervals : ['once']}
    />
    <CopyFields
      id="{key}-label"
      prefix="label"
      label={t('admin.forms.label')}
      {locale}
      value={field?.label}
    />
    <CopyFields
      id="{key}-help"
      prefix="help"
      label={t('admin.forms.help')}
      {locale}
      value={field?.help}
    />
    <Checkbox
      id="{key}-required"
      name="required"
      label={t('admin.forms.required')}
      checked={field?.required}
    />
    <Field id="{key}-options" name="options" label={t('admin.forms.options')} {locale}
      >{#snippet control(a)}<textarea {...a} name="options"
          >{field && 'options' in field
            ? field.options
                .map((o) => `${o.value}|${o.label.nl ?? ''}|${o.label.en ?? ''}`)
                .join('\n')
            : ''}</textarea
        >{/snippet}</Field
    >
    <Field
      id="{key}-hidden"
      name="hiddenValue"
      label={t('admin.forms.hiddenValue')}
      {locale}
      value={field?.type === 'hidden' ? field.value : ''}
    />
    <Condition
      scope={key}
      prefix="active"
      label={t('admin.forms.active')}
      {locale}
      fields={form.fields.slice(0, index)}
      value={field?.activeWhen}
    />
    <Condition
      scope={key}
      prefix="requiredWhen"
      label={t('admin.forms.requiredWhen')}
      {locale}
      fields={form.fields.slice(0, index)}
      value={field?.requiredWhen}
    />
    <Field id="{key}-policy" label={t('admin.forms.inactivePolicy')} {locale}
      >{#snippet control(a)}<select {...a} name="inactivePolicy"
          ><option value="discard">{t('admin.forms.discard')}</option><option
            value="reject"
            selected={field?.inactivePolicy === 'reject'}>{t('admin.forms.reject')}</option
          ></select
        >{/snippet}</Field
    >
    <Actions>
      <Button name="command" value="field" disabled={!editable}>{t('admin.forms.save')}</Button>
    </Actions>
  </form>
{/snippet}
