<!-- Localised plain text stays separate from executable templates; blank overrides inherit. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { ui } from '../../../i18n/index.js';
  import { Button, Field } from '../ui/index.js';
  let {
    prefix,
    id,
    label,
    locale,
    value = {},
    multiline = false,
    locales = ['nl', 'en'],
    requiredLocale,
    insert = [],
    editable = true,
  }: {
    prefix: string;
    id: string;
    label: string;
    locale: string;
    value?: Record<string, string>;
    multiline?: boolean;
    locales?: readonly string[];
    requiredLocale?: string | undefined;
    insert?: { label: string; code: string }[];
    editable?: boolean;
  } = $props();
  const t = $derived(ui(locale));
  let enhanced = $state(false);
  onMount(() => {
    enhanced = true;
  });

  function insertAtCursor(controlId: string, code: string) {
    const control = document.getElementById(controlId);
    if (!(control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement)) return;
    control.setRangeText(code, control.selectionStart ?? 0, control.selectionEnd ?? 0, 'end');
    control.focus();
  }
</script>

{#each locales as lang (lang)}
  <Field
    id="{id}-{lang}"
    label={`${label} (${lang})`}
    {locale}
    name="{prefix}.{lang}"
    value={value[lang] ?? ''}
    required={lang === requiredLocale}
  >
    {#snippet control(attrs)}
      {#if multiline}<textarea {...attrs} name="{prefix}.{lang}" rows="4" readonly={!editable}
          >{value[lang] ?? ''}</textarea
        >{:else}<input
          {...attrs}
          name="{prefix}.{lang}"
          value={value[lang] ?? ''}
          readonly={!editable}
        />{/if}
    {/snippet}
  </Field>
  {#if insert.length}
    <details class="tokens">
      <summary>{t('admin.forms.insertField')} ({lang})</summary>
      <ul>
        {#each insert as field (field.code)}
          <li>
            {#if enhanced && editable}
              <Button
                type="button"
                variant="secondary"
                onclick={() => insertAtCursor(`${id}-${lang}`, field.code)}
              >
                {field.label}
              </Button>
            {:else}
              {field.label} <code>{field.code}</code>
            {/if}
          </li>
        {/each}
      </ul>
    </details>
  {/if}
{/each}

<style>
  .tokens code {
    overflow-wrap: anywhere;
  }
  .tokens ul {
    display: grid;
    gap: var(--space-2);
    padding-inline-start: var(--space-5);
  }
</style>
