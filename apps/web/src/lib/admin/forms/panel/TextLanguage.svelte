<!-- The language of the texts in the panel of a field. Every language is in the form and is posted;
     a radio button per language decides which texts show, in CSS alone (text-language.css), so
     switching asks nothing, loses nothing and needs no script. The choice itself is posted as
     `currentPreview`, the language the preview of the form opens in next.
     Rejected: all languages under each other, which makes a label and a help text four boxes, and
     buttons that post the field to switch. -->
<script lang="ts">
  import './text-language.css';
  import { ui } from '../../../../i18n/index.js';

  let {
    locale,
    locales,
    shown,
    missing,
  }: {
    locale: string;
    locales: readonly string[];
    shown: string;
    /** The languages without a label yet. */
    missing: readonly string[];
  } = $props();
  const t = $derived(ui(locale));
  const names = $derived(new Intl.DisplayNames([locale], { type: 'language' }));
  const name = (lang: string) => {
    const words = names.of(lang) ?? lang;
    return words.charAt(0).toLocaleUpperCase(locale) + words.slice(1);
  };
</script>

{#if locales.length > 1}
  <fieldset class="text-language">
    <legend class="ui-visually-hidden">{t('admin.forms.textLanguage')}</legend>
    {#each locales as lang (lang)}
      <label
        ><input
          class="ui-visually-hidden"
          type="radio"
          name="currentPreview"
          value={lang}
          checked={lang === shown}
        /><span>{name(lang)}</span><small data-missing={lang} hidden={!missing.includes(lang)}
          >{t('admin.forms.textMissing')}</small
        ></label
      >
    {/each}
  </fieldset>
{:else}
  <input type="hidden" name="currentPreview" value={shown} />
{/if}
