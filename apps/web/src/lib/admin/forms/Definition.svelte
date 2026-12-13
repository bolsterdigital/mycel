<!-- Native links open the field editor. While a draft is open the same row posts through the
     draft decision flow. Reordering has its own native form so each move uses the latest version. -->
<script lang="ts">
  import '#lib/admin/navigation/menu-list.css';
  import { pickAny, type FormDefinition } from '@mycel/core';
  import { Actions, Button, ConfirmAction, Fieldset, Icon, RowAction } from '../ui/index.js';
  import { fill, ui } from '../../../i18n/index.js';
  import FieldEditor from './FieldEditor.svelte';
  import FieldFacts from './FieldFacts.svelte';
  import {
    fieldKey,
    fieldListHref,
    fieldMove,
    fieldMoveId,
    fieldRowId,
    type Direction,
  } from './field-list.js';
  import { fieldTypes, type FieldDraft } from './field-types.js';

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
    reorder,
    moved,
    moveError,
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
    reorder: boolean;
    moved: string | null;
    moveError: string | null;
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
  const editing = $derived(!!type || form.fields.some((field) => fieldKey(field) === selected));
  const owner = $derived(editing ? 'field-editor' : 'field-list-steps');
  const labelLocale = $derived(locales.includes(locale) ? locale : fallback);
  const editAnchor = $derived('#edit-label-' + labelLocale);
  const label = (field: FormDefinition['fields'][number]) =>
    pickAny(field.label, locale, fallback) ?? field.name;
  const labels = $derived(form.fields.map(label));
  const movedIndex = $derived(form.fields.findIndex((field) => fieldKey(field) === moved));
  const directions = ['up', 'down'] as const;
  const previewQuery = $derived('&previewLocale=' + encodeURIComponent(previewLocale));
  const position = (index: number) =>
    fill(t('admin.forms.position'), { position: index + 1, total: form.fields.length });
</script>

<form
  id="field-list-steps"
  method="post"
  action={reorder
    ? '?/definition&reorder=1' + previewQuery + '#form-reorder-status'
    : '?/definition' + previewQuery}
>
  <input type="hidden" name="version" value={version} />
</form>

{#if editable && (reorder || form.fields.length > 1)}
  <Actions>
    {#if reorder}
      <Button
        id="form-reorder-done"
        variant="secondary"
        href={fieldListHref('', previewLocale) + '#form-reorder'}
        >{t('admin.forms.reorderDone')}</Button
      >
    {:else if editing}
      <Button variant="secondary" form={owner} name="leave" value="reorder" formnovalidate
        >{t('admin.forms.reorder')}</Button
      >
    {:else}
      <Button
        id="form-reorder"
        variant="secondary"
        href={fieldListHref('', previewLocale, true) + '#form-reorder-done'}
        >{t('admin.forms.reorder')}</Button
      >
    {/if}
  </Actions>
{/if}
{#if reorder}
  <p>{t('admin.forms.reorderHelp')}</p>
  <div id="form-reorder-status" tabindex="-1">
    {#if moveError}<p role="alert">{moveError}</p>
    {:else}<p role="status">
        {movedIndex >= 0
          ? fill(t('admin.forms.moved'), {
              label: labels[movedIndex]!,
              position: position(movedIndex),
            })
          : ''}
      </p>
    {/if}
  </div>
{/if}

<ol class="ui-menu-list" role="list">
  {#each form.fields as field, index (fieldKey(field))}
    {@const key = fieldKey(field)}
    {@const title = labels[index]!}
    {@const protectedAmount = field.type === 'amount' && form.kind === 'donation'}
    {@const canCopy = field.type !== 'email' && field.type !== 'consent' && !protectedAmount}
    {@const canRemove =
      field.type !== 'email' &&
      !(field.type === 'consent' && form.kind === 'signup') &&
      !protectedAmount}
    <li>
      {#if editable && selected === key && !reorder}
        <div id="edit-field" class="ui-menu-item">
          <h3>{title}</h3>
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
      {:else}
        <div class="ui-menu-item form-field-row">
          {#snippet facts()}
            <FieldFacts
              {field}
              fields={form.fields}
              {locale}
              {fallback}
              {locales}
              position={reorder || labels.indexOf(title) !== labels.lastIndexOf(title)
                ? position(index)
                : undefined}
            />
          {/snippet}
          {#if editable && !reorder}
            {@const identity = { id: fieldRowId(key), title }}
            {#if editing}
              <RowAction {...identity} form={owner} name="leave" value="field:{key}" formnovalidate>
                {@render facts()}
              </RowAction>
            {:else}
              <RowAction
                {...identity}
                href={`?field=${encodeURIComponent(key)}${previewQuery}${editAnchor}`}
              >
                {@render facts()}
              </RowAction>
            {/if}
          {:else}
            {#if reorder}
              <h3 id={fieldRowId(key)} tabindex="-1">{title}</h3>
            {:else}
              <h3>{title}</h3>
            {/if}
            <p class="ui-menu-item-facts">{@render facts()}</p>
          {/if}

          {#if reorder}
            <Actions>
              {#each directions as direction}
                {@render move(direction, index, key, title)}
              {/each}
            </Actions>
            {#each directions as direction}
              {@const adjacent = fieldMove(form.fields, index, direction)}
              {#if adjacent?.blocked}
                <p id="{fieldMoveId(key, direction)}-reason" class="ui-menu-item-facts">
                  {fill(t('admin.forms.moveBlocked'), {
                    action: t(`admin.forms.${direction}`),
                    earlier: label(adjacent.earlier),
                    later: label(adjacent.later),
                  })}
                </p>
              {/if}
            {/each}
          {:else if editable && (canCopy || canRemove)}
            <Actions>
              {#if canCopy}<details class="field-more">
                  <summary
                    >{t('admin.forms.moreActions')}<span class="ui-visually-hidden"
                      >, {title}, {position(index)}</span
                    ></summary
                  >
                  <Button variant="secondary" form={owner} name="step" value="duplicate:{key}"
                    >{t('admin.forms.duplicate')}</Button
                  >
                </details>{/if}
              {#if canRemove}
                <ConfirmAction
                  variant="link"
                  label={t('admin.forms.remove')}
                  question={t('admin.forms.removeField.question')}
                  confirm={t('admin.forms.removeField.confirm')}
                  name={title}
                  form={owner}
                  field={{ name: 'step', value: `remove:${key}` }}
                />
              {/if}
            </Actions>
          {/if}
        </div>
      {/if}
    </li>
  {/each}
</ol>
{#if editable && !reorder && form.fields.length < 64}
  {#if type}
    <div id="edit-field" class="ui-menu-item">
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
    <summary id="form-add-field">{t('admin.forms.newField')}</summary>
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
              >{:else}<Button variant="link" href="?newField={option}{previewQuery}{editAnchor}"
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

{#snippet move(direction: Direction, index: number, key: string, title: string)}
  {@const adjacent = fieldMove(form.fields, index, direction)}
  {@const id = fieldMoveId(key, direction)}
  <Button
    {id}
    variant="secondary"
    form={owner}
    name="step"
    value="{direction}:{key}"
    disabled={!adjacent || adjacent.blocked}
    aria-describedby={adjacent?.blocked ? id + '-reason' : undefined}
    aria-label="{t(`admin.forms.${direction}`)}, {title}, {position(index)}"
    ><Icon name="arrow-{direction}" />{t(`admin.forms.${direction}`)}</Button
  >
{/snippet}

<style>
  #edit-field > h3,
  .form-field-row :is(h3, p) {
    overflow-wrap: anywhere;
  }
  .form-field-row :global(button:disabled) {
    opacity: 0.6;
    cursor: default;
    text-decoration: none;
  }
  .form-field-row :global(button[name='step']:active:not(:disabled)) {
    background: var(--color-muted-bg);
  }
  .field-more > summary,
  #form-add-field {
    align-content: center;
    min-block-size: var(--tap);
    cursor: pointer;
  }
  .field-more {
    min-inline-size: 0;
  }
  .field-more[open] {
    flex-basis: 100%;
  }
</style>
