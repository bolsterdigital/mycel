<!-- Settings edit the current definition in place. The kind and consent of unrelated forms
     travel from the saved definition, so saving translated copy preserves their fingerprint. -->
<script lang="ts">
  import { JOINING_KINDS, type FormDefinition } from '@mycel/core';
  import { Actions, Button, Field } from '../ui/index.js';
  import { ui } from '../../../i18n/index.js';
  import AdminScript from '../trusted/AdminScript.svelte';
  import CopyFields from './CopyFields.svelte';

  let {
    form,
    version,
    locale,
    editable,
  }: {
    form: FormDefinition;
    version: string;
    locale: string;
    editable: boolean;
  } = $props();
  const t = $derived(ui(locale));
</script>

<AdminScript src="/_admin/unsaved.js" />
<form data-unsaved method="post" action="?/definition#form-settings" class="ui-fields">
  <input type="hidden" name="version" value={version} />
  <input type="hidden" name="command" value="settings" />
  <CopyFields
    prefix="name"
    id="definition-name"
    label={t('admin.forms.definitionName')}
    {locale}
    value={form.name}
  />
  <CopyFields
    prefix="submitLabel"
    id="submitLabel"
    label={t('admin.forms.submitLabel')}
    {locale}
    value={form.submitLabel}
  />
  {#if JOINING_KINDS.includes(form.kind)}
    {#each ['list', 'consentTextVersion'] as const as key}
      <Field
        id={key}
        name={key}
        label={t(`admin.forms.${key}`)}
        {locale}
        value={form[key]}
        required
      />
    {/each}
  {/if}
  {#if editable}<Actions><Button>{t('admin.forms.save')}</Button></Actions>{/if}
</form>
