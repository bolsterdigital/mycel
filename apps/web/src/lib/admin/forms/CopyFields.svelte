<!-- Localised plain text stays separate from executable templates; blank overrides inherit. Under a
     TextLanguage (`switched`) one language shows at a time, so a label does not name it, and an
     empty box shows in grey the words that are used instead: the text of the default language, or
     `standard` where the site has words of its own in every language. -->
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
    switched,
    standard,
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
    /** The language an empty text follows, on a form with a TextLanguage. */
    switched?: string | undefined;
    standard?: Record<string, string> | undefined;
  } = $props();
  const t = $derived(ui(locale));
</script>

{#each locales as lang, place (lang)}
  {#if switched}<div data-copy={place}>{@render field(lang)}</div>{:else}{@render field(lang)}{/if}
{/each}

{#snippet field(lang: string)}
  {@const follows = standard
    ? standard[lang]
    : switched && lang !== switched && value[lang] !== ''
      ? (value[switched] ?? '')
      : undefined}
  <Field
    id="{id}-{lang}"
    label={switched ? label : `${label} (${lang})`}
    {locale}
    name="{prefix}.{lang}"
    value={value[lang] ?? ''}
    required={lang === requiredLocale}
  >
    {#snippet control(attrs)}
      {#if multiline}<textarea
          {...attrs}
          name="{prefix}.{lang}"
          lang={switched && lang}
          placeholder={follows}
          rows={switched ? 2 : 4}
          readonly={!editable}>{value[lang] ?? ''}</textarea
        >{:else}<input
          {...attrs}
          name="{prefix}.{lang}"
          lang={switched && lang}
          placeholder={follows}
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
{/snippet}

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
