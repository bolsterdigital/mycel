<!-- Bounded typed predicates use native selects and inputs, including without JavaScript. -->
<script lang="ts">
  import { Field, Fieldset } from '../ui/index.js';
  import { ui } from '../../../i18n/index.js';
  import { pickAny, type FieldPredicate, type FormField } from '@mycel/core';
  let {
    prefix,
    label,
    locale,
    fields,
    value,
    scope = 'condition',
    posted,
    fallback,
  }: {
    scope?: string;
    posted?: Record<string, string> | undefined;
    prefix: string;
    label: string;
    locale: string;
    fields: FormField[];
    value?: FieldPredicate;
    fallback?: string;
  } = $props();
  const t = $derived(ui(locale));
  const choices = $derived(fields.filter((field) => 'options' in field));
  const atoms = $derived(value ? ('conditions' in value ? value.conditions : [value]) : []);
</script>

<Fieldset legend={label}>
  <Field
    id="{scope}-{prefix}-mode"
    name="{prefix}.mode"
    label={t('admin.forms.condition')}
    {locale}
  >
    {#snippet control(attrs)}<select {...attrs} name="{prefix}.mode">
        {#each ['', 'atom', 'and', 'or'] as mode}<option
            value={mode}
            selected={mode ===
              (posted?.[prefix + '.mode'] ??
                (value ? ('conditions' in value ? value.op : 'atom') : ''))}
            >{t(`admin.forms.${mode || 'none'}` as 'admin.forms.none')}</option
          >{/each}
      </select>{/snippet}</Field
  >
  <details open={!!posted?.[prefix + '.mode']}>
    <summary>{t('admin.forms.condition')}</summary>
    {#each Array.from({ length: 8 }, (_, i) => i) as i}
      {@const atom = atoms[i]}
      {@const raw = (key: string) => posted?.[prefix + '.' + i + '.' + key]}
      {@const selectedField = raw('field') ?? atom?.fieldId}
      <Fieldset legend={`${t('admin.forms.condition')} ${i + 1}`}>
        <Field id="{scope}-{prefix}-{i}-field" label={t('admin.forms.field')} {locale}>
          {#snippet control(attrs)}<select {...attrs} name="{prefix}.{i}.field"
              ><option value=""></option>
              {#if selectedField && !fields.some((f) => (f.id ?? f.name) === selectedField)}
                <option value={selectedField} selected
                  >{t('admin.forms.unavailableField')} ({selectedField})</option
                >
              {/if}
              {#each fields as f}<option
                  value={f.id ?? f.name}
                  selected={(f.id ?? f.name) === selectedField}
                  >{fallback ? (pickAny(f.label, locale, fallback) ?? f.name) : f.name}</option
                >{/each}</select
            >{/snippet}
        </Field>
        <Field id="{scope}-{prefix}-{i}-op" label={t('admin.forms.operator')} {locale}>
          {#snippet control(attrs)}<select {...attrs} name="{prefix}.{i}.op"
              >{#each ['equals', 'not-equals', 'present'] as op}<option
                  value={op}
                  selected={op === (raw('op') ?? atom?.op)}
                  >{t(`admin.forms.${op}` as 'admin.forms.equals')}</option
                >{/each}</select
            >{/snippet}</Field
        >
        <Field id="{scope}-{prefix}-{i}-type" label={t('admin.forms.valueType')} {locale}>
          {#snippet control(attrs)}<select {...attrs} name="{prefix}.{i}.type"
              >{#each ['string', 'boolean', 'number'] as type}<option
                  value={type}
                  selected={posted
                    ? raw('type') === type
                    : atom && 'value' in atom
                      ? typeof atom.value === type
                      : type === 'string'}
                  >{t(`admin.forms.${type}` as 'admin.forms.string')}</option
                >{/each}</select
            >{/snippet}</Field
        >
        {#if fallback && choices.length}
          <Field id="{scope}-{prefix}-{i}-choice" label={t('admin.forms.conditionOption')} {locale}>
            {#snippet control(attrs)}
              <select {...attrs} name="{prefix}.{i}.optionValue">
                <option value="">{t('admin.forms.conditionOtherValue')}</option>
                {#each choices as choice (choice.name)}
                  {@const id = choice.id ?? choice.name}
                  <optgroup label={pickAny(choice.label, locale, fallback!) ?? choice.name}>
                    {#each choice.options as option (option.value)}
                      <option
                        value={JSON.stringify([id, option.value])}
                        selected={posted
                          ? raw('optionValue') === JSON.stringify([id, option.value])
                          : atom?.fieldId === id && 'value' in atom && atom.value === option.value}
                      >
                        {pickAny(option.label, locale, fallback!) ?? option.value}
                      </option>
                    {/each}
                  </optgroup>
                {/each}
              </select>
            {/snippet}
          </Field>
        {/if}
        <Field
          id="{scope}-{prefix}-{i}-value"
          name="{prefix}.{i}.value"
          label={t('admin.forms.value')}
          {locale}
          value={posted ? raw('value') : atom && 'value' in atom ? String(atom.value) : ''}
        />
      </Fieldset>
    {/each}
  </details>
</Fieldset>
