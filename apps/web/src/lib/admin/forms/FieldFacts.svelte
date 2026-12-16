<!-- Summarise the stored field without opening its controls. Show the triggering field and
     option in the current language so a generic "conditional" badge is not the only signal. -->
<script lang="ts">
  import { pickAny, type FormField } from '@mycel/core';
  import { fill, ui } from '../../../i18n/index.js';
  import { conditionAtoms, fieldKey } from './field-list.js';

  let {
    field,
    fields,
    locale,
    fallback,
    locales,
    position,
  }: {
    field: FormField;
    fields: FormField[];
    locale: string;
    fallback: string;
    locales: readonly string[];
    position?: string | undefined;
  } = $props();
  const t = $derived(ui(locale));
  const missing = $derived(locales.filter((language) => !field.label[language]));
  const inherited = $derived(
    locales.filter((language) => field.help?.[fallback] && field.help[language] === undefined)
  );
</script>

{t(`admin.forms.option.${field.type}`)}
{#if field.required}
  · {t('admin.forms.required')}{/if}
{#if position}
  · {position}{/if}
{#if field.activeWhen}
  {@render condition(field.activeWhen, t('admin.forms.active'))}
{/if}
{#if field.requiredWhen}
  {@render condition(field.requiredWhen, t('admin.forms.requiredWhen'))}
{/if}
{#if 'layout' in field && field.layout}
  <span class="fact">{t('admin.forms.layout')}: {t(`admin.forms.layout.${field.layout}`)}</span>
{/if}
{#if field.inactivePolicy === 'reject'}
  <span class="fact">{t('admin.forms.inactivePolicy')}: {t('admin.forms.reject')}</span>
{/if}
{#if missing.length}
  <span class="fact"
    >{fill(t('admin.forms.translationMissing'), { languages: missing.join(', ') })}</span
  >
{/if}
{#if inherited.length}
  <span class="fact"
    >{fill(t('admin.forms.helpInherited'), { languages: inherited.join(', ') })}</span
  >
{/if}

{#snippet condition(predicate: NonNullable<FormField['activeWhen']>, heading: string)}
  <span class="fact">
    {heading}:
    {#each conditionAtoms(predicate) as atom, index}
      {@const source = fields.find((candidate) => fieldKey(candidate) === atom.fieldId)}
      {@const sourceLabel = source
        ? (pickAny(source.label, locale, fallback) ?? source.name)
        : atom.fieldId}
      {@const option =
        source && 'options' in source && 'value' in atom
          ? source.options.find((item) => item.value === atom.value)
          : undefined}
      {#if index && 'conditions' in predicate}
        {t(`admin.forms.conditionJoin.${predicate.op}`)}
      {/if}
      {sourceLabel}
      {t(`admin.forms.${atom.op}`)}
      {#if 'value' in atom}{option
          ? (pickAny(option.label, locale, fallback) ?? option.value)
          : String(atom.value)}{/if}
    {/each}
  </span>
{/snippet}

<style>
  .fact {
    display: block;
  }
</style>
