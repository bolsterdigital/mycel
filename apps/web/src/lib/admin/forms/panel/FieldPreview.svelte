<!-- The one field of an open panel as a visitor sees it: the preview of the form with only that
     field in it, one frame per language, of which the chosen one shows (TextLanguage).
     static/_admin/field-panel.js types along in it; without the script it shows what is stored.
     Rejected: the whole form beside the list and the panel, for which a laptop has no room, and the
     field drawn in the admin, which would be a second version of the site's form styles. -->
<script lang="ts">
  import { ui } from '../../../../i18n/index.js';
  import AdminScript from '../../trusted/AdminScript.svelte';

  let { src, locale, locales }: { src: string; locale: string; locales: readonly string[] } =
    $props();
  const t = $derived(ui(locale));
</script>

<AdminScript src="/_admin/form-preview.js" />
<figure>
  <figcaption>{t('admin.forms.fieldPreview')}</figcaption>
  {#each locales as lang, place (lang)}
    <iframe
      data-copy={place}
      data-form-preview={lang}
      loading="lazy"
      src="{src}&locale={lang}"
      title={`${t('admin.forms.fieldPreview')} (${lang})`}
    ></iframe>
  {/each}
</figure>

<style>
  figure {
    margin: 0;
    overflow: clip;
    border: var(--border-width) solid var(--color-border);
    border-radius: var(--radius);
  }
  figcaption {
    padding: var(--space-0) var(--space-1);
    font-size: var(--step--1);
    color: var(--color-muted-fg);
    border-block-end: var(--border-width) solid var(--color-border);
  }
  /* No `display` here: this style is in no layer, so it would win from the choice of a language. */
  iframe {
    vertical-align: top;
    inline-size: 100%;
    block-size: 9rem;
    border: 0;
  }
</style>
