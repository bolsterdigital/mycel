<!-- An answer to try for each field of a form: what the preview of its mail fills in. -->
<script lang="ts">
  import { pickAny, type FormDefinition } from '@mycel/core';
  import { Checkbox, Field } from '../../ui/index.js';

  let {
    form,
    locale,
    fallback,
    values = {},
  }: {
    form: FormDefinition;
    locale: string;
    fallback: string;
    /** What was tried before, by the name of the field. */
    values?: Record<string, string | boolean | string[] | undefined> | undefined;
  } = $props();
  const text = (name: string) => {
    const value = values[name];
    return typeof value === 'string' ? value : undefined;
  };
  const chosen = (name: string, option: string) => {
    const value = values[name];
    return Array.isArray(value) ? value.includes(option) : value === option;
  };
</script>

{#each form.fields as f}
  {@const label = pickAny(f.label, locale, fallback) ?? f.name}
  {#if ['checkbox', 'consent', 'name-consent'].includes(f.type)}<Checkbox
      id="sample-{f.name}"
      name="sample.{f.name}"
      {label}
      checked={values[f.name] === true}
    />
  {:else if f.type === 'choice' || f.type === 'multiple-choice'}
    <Field id="sample-{f.name}" {label} {locale}
      >{#snippet control(a)}<select
          {...a}
          name="sample.{f.name}"
          multiple={f.type === 'multiple-choice'}
          >{#each f.options as o}<option value={o.value} selected={chosen(f.name, o.value)}
              >{pickAny(o.label, locale, fallback) ?? o.value}</option
            >{/each}</select
        >{/snippet}</Field
    >
  {:else}<Field
      id="sample-{f.name}"
      name="sample.{f.name}"
      {label}
      {locale}
      value={text(f.name) ?? (f.type === 'hidden' ? f.value : '')}
    />{/if}
{/each}
