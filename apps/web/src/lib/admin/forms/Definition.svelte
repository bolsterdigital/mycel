<!-- Native links open the field editor. While a draft is open the same row posts through the
     draft decision flow. Reordering has its own native form so each move uses the latest version.
     Adding a field is the main thing to do here: a button above the list and one under it open the
     same dialog of field types, and a form that only asks for an e-mail address shows them at once.
     Rejected: a disclosure under the list, two screens down on a form of nine fields. -->
<script lang="ts">
  import '../ui/form/picker.css';
  import '#lib/admin/navigation/menu-list.css';
  import { pickAny, type FormDefinition } from '@mycel/core';
  import {
    Actions,
    Button,
    ConfirmAction,
    Dialog,
    Icon,
    Notice,
    RowAction,
    Section,
  } from '../ui/index.js';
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
  import { fieldIcons, fieldTypes, type FieldDraft } from './field-types.js';

  let {
    form,
    version,
    campaign,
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
    /** Whether a campaign has this form: only then can a visitor let their name show (ADR 049). */
    campaign: boolean;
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
        !(
          type === 'name-consent' &&
          (!campaign || form.fields.some((field) => field.type === 'name-consent'))
        ) &&
        !(type === 'amount' && form.kind === 'donation')
    )
  );
  const wanted = $derived(available.find((option) => option === newType));
  /** That box is about a name, so a text field to ask for it comes first. */
  const nameMissing = $derived(
    wanted === 'name-consent' && !form.fields.some((field) => field.type === 'text')
  );
  const type = $derived(nameMissing ? undefined : wanted);
  const editing = $derived(!!type || form.fields.some((field) => fieldKey(field) === selected));
  const owner = $derived(editing ? 'field-editor' : 'field-list-steps');
  const canAdd = $derived(editable && !reorder && form.fields.length < 64);
  /** Nothing but the e-mail field yet, so choosing a type is the next step. */
  const first = $derived(canAdd && !editing && form.fields.length === 1);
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

{#if editable && !first}
  <Actions>
    {#if reorder}
      <Button
        id="form-reorder-done"
        variant="secondary"
        href={fieldListHref('', previewLocale) + '#form-reorder'}
        >{t('admin.forms.reorderDone')}</Button
      >
    {:else}
      {#if canAdd}{@render add(editing ? 'secondary' : 'primary')}{/if}
      {#if form.fields.length > 1}
        {#if editing}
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
      {/if}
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
    {@const canCopy =
      !['email', 'consent', 'name-consent'].includes(field.type) && !protectedAmount}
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
        <div class="ui-menu-item form-field-row" class:navigation={editable && !reorder}>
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
          {#snippet actions()}
            {#if canCopy}
              <Button
                variant="link"
                form={owner}
                name="step"
                value="duplicate:{key}"
                aria-label="{t('admin.forms.duplicate')}, {title}, {position(index)}"
                >{t('admin.forms.duplicate')}</Button
              >
            {/if}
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
          {/snippet}
          {#if editable && !reorder}
            {@const identity = {
              id: fieldRowId(key),
              title,
              actions: canCopy || canRemove ? actions : undefined,
            }}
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
          {/if}
        </div>
      {/if}
    </li>
  {/each}
</ol>
{#if canAdd}
  {#if nameMissing}
    <div id="edit-field">
      <Notice tone="warning" live={false}><p>{t('admin.forms.nameField.missing')}</p></Notice>
    </div>
  {/if}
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
  {#if first}
    <Section id="form-add-field" title={t('admin.forms.newField')} level={3} {locale}>
      {@render types()}
    </Section>
  {:else}
    <Actions>{@render add('secondary', 'form-add-field')}</Actions>
    <Dialog id="field-types" title={t('admin.forms.chooseType')} {locale}>{@render types()}</Dialog>
  {/if}
{/if}

{#snippet add(variant: 'primary' | 'secondary', id?: string)}
  <Button {id} {variant} type="button" commandfor="field-types" command="show-modal"
    ><Icon name="plus" />{t('admin.forms.newField')}</Button
  >
{/snippet}

{#snippet types()}
  <div id="field-type-picker" class="ui-picker-grid compact">
    {#each available as option (option)}
      {#snippet tile()}
        <Icon name={fieldIcons[option]} />
        <span>{t(`admin.forms.option.${option}`)}</span>
      {/snippet}
      {#if editing}
        <button
          class="ui-picker-option"
          type="submit"
          form={owner}
          name="leave"
          value="new:{option}"
          formnovalidate>{@render tile()}</button
        >
      {:else}
        <a class="ui-picker-option" href="?newField={option}{previewQuery}{editAnchor}"
          >{@render tile()}</a
        >
      {/if}
    {/each}
  </div>
{/snippet}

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
  .form-field-row :global(button[name='step']:active:not(:disabled)) {
    background: var(--color-muted-bg);
  }
  /* On one line with the heading of the preview beside it. */
  #field-list-steps + :global(.ui-actions-host) {
    margin-block-start: 0;
  }
  /* A field that was just added leads here: the list above stays in sight, with that field last. */
  :global(#form-add-field) {
    scroll-margin-block-start: 50dvh;
  }
  /* The link and its actions fill the card, so the whole row is a target and no taller than that. */
  .form-field-row.navigation {
    padding: 0;
  }
</style>
