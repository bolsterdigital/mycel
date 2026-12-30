<!-- Localised plain text stays separate from executable templates; blank overrides inherit. -->
<script lang="ts">
  import { ui } from '../../../i18n/index.js';
  import { Button, Field, Fold } from '../ui/index.js';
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
    <Fold
      class="tokens"
      data-mail-field="{id}-{lang}"
      label={`${t('admin.forms.insertField')} (${lang})`}
    >
      <ul class="token-list" role="list">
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
    </Fold>
  {/if}
{/each}

<style>
  .token-list {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-2);
    padding: 0;
    list-style: none;
  }
  .token-list code {
    overflow-wrap: anywhere;
  }
</style>
