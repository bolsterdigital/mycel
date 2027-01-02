<!-- One field of a form in the panel beside the list (PanelPage). The chosen type controls which
     native settings can be edited. The stored identity stays read-only because submissions,
     conditions and integrations keep using it. In sight are the words, whether it is required and
     what belongs to the type; folded is what few people change, each fold saying how it stands.
     Rejected: tabs for those, which hide that a field has a condition. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { page } from '$app/state';
  import {
    pickAny,
    translate,
    type FieldPredicate,
    type FormDefinition,
    type FormField,
  } from '@mycel/core';
  import {
    Actions,
    Button,
    Checkbox,
    Choices,
    Field,
    Fold,
    Icon,
    Notice,
    Panel,
  } from '../ui/index.js';
  import { fill, ui } from '../../../i18n/index.js';
  import AdminScript from '../trusted/AdminScript.svelte';
  import FieldPreview from './panel/FieldPreview.svelte';
  import Condition from './Condition.svelte';
  import CopyFields from './CopyFields.svelte';
  import OptionRows from './OptionRows.svelte';
  import TextLanguage from './panel/TextLanguage.svelte';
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
    preview,
    problem,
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
    /** The address of this field as a visitor sees it, without a language. */
    preview?: string | undefined;
    /** Why the last save was refused, above the fields. */
    problem?: Snippet | undefined;
  } = $props();

  const t = $derived(ui(locale));
  const value = $derived(field);
  const posted = $derived(draft?.values);
  /** The texts as posted or as stored. An empty box has no key, so it shows what it follows; only
   *  a text that is stored as empty on purpose does not. */
  function copy(prefix: string, stored?: Record<string, string>) {
    if (!posted) return stored;
    return Object.fromEntries(
      locales
        .map((lang) => [lang, posted[prefix + '.' + lang] || (stored?.[lang] && '')] as const)
        .filter((pair): pair is [string, string] => pair[1] !== undefined)
    );
  }
  const key = $derived(field?.id ?? field?.name ?? posted?.fieldId ?? '');
  const actionQuery = $derived(
    (key ? `field=${encodeURIComponent(key)}` : `newField=${type}`) +
      '&previewLocale=' +
      encodeURIComponent(previewLocale)
  );
  const shown = $derived(posted?.currentPreview ?? previewLocale);
  const groups = $derived(posted?.groups ?? page.url.searchParams.get('groups'));
  const prefix = 'edit';
  /** Both conditions in words. A posted one is not stored yet: its fold stands open. */
  const unsaved = $derived(!!(posted?.['active.mode'] || posted?.['requiredWhen.mode']));
  const conditions = $derived.by(() => {
    const words = (when: FieldPredicate | undefined) =>
      when && !posted && conditionText(when, { fields: form.fields, t, locale, fallback });
    const [active, required] = [words(value?.activeWhen), words(value?.requiredWhen)];
    if (active && active === required) return `${t('admin.forms.activeAndRequired')}: ${active}`;
    return (
      [
        active && `${t('admin.forms.active')}: ${active}`,
        required && `${t('admin.forms.requiredWhen')}: ${required}`,
      ]
        .filter(Boolean)
        .join(' · ') || t('admin.forms.conditions.none')
    );
  });
  /** The first field has nothing before it to depend on. */
  const conditional = $derived(
    index > 0 || unsaved || !!(value?.activeWhen || value?.requiredWhen || value?.inactivePolicy)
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
  const limited = $derived(type === 'text' || type === 'textarea');
  const layout = $derived(
    (posted?.layout ?? (value && 'layout' in value ? value.layout : '')) || ''
  );
  const maxLength = $derived(
    posted?.maxLength ?? (value && 'maxLength' in value ? value.maxLength : undefined)
  );
  const wrongLength = $derived(!!draft?.failed && draft.invalidLength);
  const size = $derived(
    [
      short && t(`admin.forms.layout.${layout || 'full'}` as 'admin.forms.layout.full'),
      limited &&
        (maxLength
          ? fill(t('admin.forms.size.max'), { n: maxLength })
          : t('admin.forms.size.unlimited')),
    ]
      .filter(Boolean)
      .join(' · ')
  );
  const title = $derived(
    (copy('label', value?.label) ?? {})[shown] ||
      (value && (pickAny(value.label, locale, fallback) ?? value.name)) ||
      t(`admin.forms.option.${type}`)
  );
  const labels = $derived(copy('label', value?.label ?? proposed) ?? {});
  const rows = $derived(
    draft?.rows ??
      (field && 'options' in field
        ? field.options.map((option, index) => ({ origin: String(index), label: option.label }))
        : [{ origin: '', label: {} }])
  );
</script>

<svelte:head
  ><AdminScript src="/_admin/unsaved.js" /><AdminScript src="/_admin/field-panel.js" /></svelte:head
>
<form
  id="field-editor"
  data-unsaved
  data-dirty={draft ? 'true' : undefined}
  data-source-language={fallback}
  method="post"
  action="?/field&{actionQuery}#field-response"
  class="ui-panel"
  novalidate
>
  {#if removed}
    <!-- Enter in a draft control keeps the draft. Only the visible button discards it. -->
    <button hidden name="decision" value="stay">{t('admin.forms.stay')}</button>
  {/if}
  <Panel
    id="edit-field"
    kind={field || removed ? t(`admin.forms.option.${type}`) : t('admin.forms.newField')}
    {title}
  >
    {#snippet close()}
      {#if !removed}
        <Button variant="link" name="leave" value="close" formnovalidate
          ><Icon name="x" />{t('admin.forms.cancelEdit')}</Button
        >
      {/if}
    {/snippet}
    {#snippet head()}
      <TextLanguage {locale} {locales} {shown} missing={locales.filter((lang) => !labels[lang])} />
    {/snippet}
    {#snippet foot()}
      <Actions>
        {#if removed}
          <Button variant="danger" name="decision" value="discard">
            {t('admin.forms.removedDraft.discard')}
          </Button>
        {:else}
          <Button name="command" value="field">{t('admin.forms.save')}</Button>
        {/if}
      </Actions>
    {/snippet}

    <input type="hidden" name="version" value={posted?.version ?? version} />
    <input type="hidden" name="fieldId" value={key} />
    <input type="hidden" name="type" value={type} />
    <div id="field-response" tabindex="-1">
      {#if draft?.destination && !removed}
        <input type="hidden" name="pending" value={draft.destination} />
        <Notice tone="warning" title={t('admin.forms.unsaved')}>
          <Actions stack>
            <Button name="decision" value="save">{t('admin.forms.continue')}</Button>
            <Button
              variant="secondary"
              name="decision"
              value="stay"
              formaction="?/field&{actionQuery}#edit-label-{shown}">{t('admin.forms.stay')}</Button
            >
            <Button variant="danger" name="decision" value="discard"
              >{t('admin.forms.discardDraft')}</Button
            >
          </Actions>
        </Notice>
      {:else}{@render problem?.()}{/if}
    </div>
    {#if preview && type !== 'hidden'}
      <FieldPreview src={preview} {locale} {locales} />
    {/if}
    <CopyFields
      id="{prefix}-label"
      prefix="label"
      label={t('admin.forms.label')}
      {locale}
      {locales}
      value={labels}
      switched={fallback}
      requiredLocale={field || removed ? undefined : fallback}
      editable={!removed}
      multiline={removed}
    />
    {#if type !== 'hidden'}
      <CopyFields
        id="{prefix}-help"
        prefix="help"
        label={t('admin.forms.help')}
        {locale}
        {locales}
        value={copy('help', value?.help)}
        switched={fallback}
        editable={!removed}
        multiline
      />
      {#if type === 'url'}
        <p class="ui-hint">
          {t('admin.forms.helpExample')}
          {#each locales as lang, place (lang)}<q data-copy={place} {lang}
              >{ui(lang)('admin.forms.linkExample')}</q
            >{/each}
        </p>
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

    {#if type === 'amount'}
      <Field
        id="{prefix}-presets"
        name="presets"
        label={t('admin.forms.presets')}
        hint={t('admin.forms.presets.hint')}
        {locale}
        value={posted?.presets ??
          (value?.type === 'amount' ? value.presets?.join(', ') : undefined)}
        readonly={removed}
      />
      <Checkbox
        id="{prefix}-custom"
        name="custom"
        label={t('admin.forms.custom')}
        checked={posted
          ? posted.custom === 'on'
          : value?.type !== 'amount' || value.custom !== false}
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
        switched={fallback}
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

    {#if type === 'number' || type === 'amount'}
      {#each ['min', 'max'] as const as limit (limit)}
        <Field
          id="{prefix}-{limit}"
          name={limit}
          size="xs"
          type="number"
          step="any"
          label={t(`admin.forms.option.${limit}`)}
          {locale}
          value={posted?.[limit] ?? (value && 'min' in value ? value[limit] : undefined)}
          readonly={removed}
        />
      {/each}
    {/if}

    {#if conditional}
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
                value={(posted?.inactivePolicy ?? value?.inactivePolicy) === 'discard'
                  ? 'discard'
                  : ''}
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
    {/if}
    {#if short || limited}
      <Fold
        data-field-group="size"
        label={t(
          short && limited
            ? 'admin.forms.size'
            : short
              ? 'admin.forms.layout'
              : 'admin.forms.option.maxLength'
        )}
        current={size}
        open={wrongLength || groups?.includes('size')}
      >
        {#if short}
          <Field id="{prefix}-layout" label={t('admin.forms.layout')} size="s" {locale}>
            {#snippet control(attrs)}
              <select {...attrs} name="layout">
                {#each ['', 'half', 'compact'] as option (option)}
                  <option value={option} selected={option === layout}>
                    {t(`admin.forms.layout.${option || 'full'}` as 'admin.forms.layout.full')}
                  </option>
                {/each}
              </select>
            {/snippet}
          </Field>
        {/if}
        {#if limited}
          <Field
            id="{prefix}-maxLength"
            name="maxLength"
            size="s"
            error={wrongLength ? t('admin.forms.lengthError') : undefined}
            type="number"
            step="1"
            label={t('admin.forms.option.maxLength')}
            {locale}
            value={maxLength}
            readonly={removed}
          />
        {/if}
      </Fold>
    {/if}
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
  </Panel>
</form>

<style>
  dd {
    overflow-wrap: anywhere;
  }
</style>
