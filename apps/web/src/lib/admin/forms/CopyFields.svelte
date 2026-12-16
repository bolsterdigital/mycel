<!-- Localised plain text stays separate from executable templates; blank overrides inherit. -->
<script lang="ts">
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
    <details class="tokens" data-mail-field="{id}-{lang}">
      <summary>{t('admin.forms.insertField')} ({lang})</summary>
      <ul>
        {#each insert as field (field.code)}
          <li>
            {#if editable}
              <span hidden data-mail-insert>
                <Button type="button" variant="secondary" data-mail-token={field.code}>
                  {field.label}
                </Button>
              </span>
            {/if}
            <span data-mail-code>{field.label} <code>{field.code}</code></span>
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
