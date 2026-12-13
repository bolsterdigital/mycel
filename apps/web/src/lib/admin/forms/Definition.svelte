<!-- Native per-field saves retain stable ids and all untouched locales. Shared controls own layout. -->
<script lang="ts">
  import '#lib/admin/navigation/menu-list.css';
  import { pickAny, type FormDefinition, type FormField } from '@mycel/core';
  import { Actions, Badge, Button, ConfirmAction, Fieldset } from '../ui/index.js';
  import { ui } from '../../../i18n/index.js';
  import FieldEditor from './FieldEditor.svelte';
  import { fieldTypes } from './field-types.js';
  import type { FieldDraft } from './field-types.js';
  let {
    form,
    version,
    locale,
    editable,
    fallback,
    selected,
    newType,
    locales,
    draft,
    previewLocale,
  }: {
    form: FormDefinition;
    version: string;
    locale: string;
    editable: boolean;
    fallback: string;
    selected: string | null;
    newType: string | null;
    locales: readonly string[];
    draft?: FieldDraft | undefined;
    previewLocale: string;
  } = $props();
  const t = $derived(ui(locale));
  const available = $derived(
    fieldTypes.filter(
      (type) =>
        type !== 'email' &&
        !(type === 'consent' && form.fields.some((field) => field.type === 'consent')) &&
        !(type === 'amount' && form.kind === 'donation')
    )
  );
  const type = $derived(available.find((option) => option === newType));
  const editing = $derived(!!type || form.fields.some((f) => (f.id ?? f.name) === selected));
  const owner = $derived(editing ? 'field-editor' : 'field-list-steps');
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
            {#if editing}
              <Button
                variant="link"
                form={owner}
                name="leave"
                value="field:{key}"
                formnovalidate
                aria-label="{t('admin.forms.editField')}: {label}"
                >{t('admin.forms.editField')}</Button
              >
            {:else}
              <Button
                variant="link"
                href="?field={key}#edit-field"
                aria-label="{t('admin.forms.editField')}: {label}"
                >{t('admin.forms.editField')}</Button
              >
            {/if}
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
                form={owner}
                field={{ name: 'step', value: `remove:${key}` }}
              />
            {/if}
          </Actions>
        {/if}
      </div>
      {#if editable && selected === key}
        <div id="edit-field" class="selected-editor">
          <FieldEditor
            {field}
            {form}
            {index}
            {locale}
            {fallback}
            {locales}
            {version}
            {draft}
            {previewLocale}
            type={field.type}
          />
        </div>
      {/if}
    </li>
  {/each}
</ol>
{#if editable && form.fields.length < 64}
  {#if type}
    <div id="edit-field">
      <h3>{t(`admin.forms.option.${type}`)}</h3>
      <FieldEditor
        {form}
        index={form.fields.length}
        {locale}
        {fallback}
        {locales}
        {version}
        {draft}
        {previewLocale}
        {type}
      />
    </div>
  {/if}
  <details>
    <summary>{t('admin.forms.newField')}</summary>
    <Fieldset legend={t('admin.forms.chooseType')}>
      <ul class="ui-menu-list">
        {#each available as option (option)}
          <li class="ui-menu-item">
            {#if editing}<Button
                variant="link"
                form={owner}
                name="leave"
                value="new:{option}"
                formnovalidate>{t(`admin.forms.option.${option}`)}</Button
              >{:else}<Button variant="link" href="?newField={option}#edit-field"
                >{t(`admin.forms.option.${option}`)}</Button
              >
            {/if}
            <p>{t(`admin.forms.typeHelp.${option}`)}</p>
          </li>
        {/each}
      </ul>
    </Fieldset>
  </details>
{/if}

{#snippet step(command: 'duplicate' | 'up' | 'down', key: string, label: string)}
  <Button
    variant="secondary"
    form={owner}
    name="step"
    value="{command}:{key}"
    aria-label="{t(`admin.forms.${command}`)}: {label}">{t(`admin.forms.${command}`)}</Button
  >
{/snippet}

<style>
  .ui-menu-item p {
    overflow-wrap: anywhere;
  }
  .selected-editor {
    margin-block-start: var(--space-2);
  }
</style>
