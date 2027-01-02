<!-- What a form is for, as radio buttons with a line about each kind: on the screen of a new form and
     under General of one that exists. Rejected: a select, in which those lines have no place. -->
<script lang="ts">
  import type { FormKind } from '@mycel/core';
  import { Choices } from '../ui/index.js';
  import { ui } from '../../../i18n/index.js';

  let {
    id,
    locale,
    options,
    selected,
  }: {
    id: string;
    locale: string;
    /** A kind, or `membership:<tier>` for the form that sells one tier. */
    options: readonly { value: string; label: string }[];
    selected: string;
  } = $props();
  const t = $derived(ui(locale));
</script>

<Choices
  {id}
  name="kind"
  legend={t('admin.forms.kind')}
  {locale}
  {options}
  selected={[selected]}
  optionLabel={about}
/>

{#snippet about(option: { value: string; label: string })}
  <span class="ui-choice-about">
    <span>{option.label}</span>
    <span class="ui-hint"
      >{t(`admin.forms.kind.${option.value.split(':')[0] as FormKind}.about`)}</span
    >
  </span>
{/snippet}
