<!-- What stands under one photo of a gallery: the caption of its file, none, or its own. The
     file's words are there to read while the photo follows them, the text field only while it has
     its own; the stylesheet decides that from the choice (photo-grid.css), so it needs no script
     and words typed under one choice are still there after a look at another. Rejected: all three
     at once, as an image block shows them, which is two parts too many in a dialog that is walked
     through photo by photo. -->
<script lang="ts">
  import { fill, ui } from '../../../../i18n/index.js';
  import Field from '../form/Field.svelte';

  let {
    id,
    name,
    values,
    invalid,
    locales,
    locale,
    inherited,
  }: {
    id: string;
    /** The form name of the caption; each content language adds its own. */
    name: string;
    values: Readonly<Record<string, string>>;
    /** The form names a save refused. */
    invalid: readonly string[];
    /** The content languages on the screen: one on the edit screen. */
    locales: readonly string[];
    locale: string;
    /** The file's own caption per language; none when the file cannot be read. */
    inherited: Readonly<Record<string, string>> | undefined;
  } = $props();

  const t = $derived(ui(locale));
  const MODES = ['inherit', 'hide', 'own'] as const;
</script>

{#each locales as language (language)}
  {@const own = `${name}.${language}`}
  {@const words = inherited?.[language]?.trim()}
  <div class="ui-caption">
    <Field
      id="{id}-{language}-mode"
      label={t('admin.block.caption.mode')}
      {locale}
      invalid={invalid.includes(`${own}.mode`)}
    >
      {#snippet control(attributes)}
        <select name="{own}.mode" {...attributes}>
          {#each MODES as mode (mode)}
            <option value={mode} selected={(values[`${own}.mode`] || 'inherit') === mode}
              >{t(`admin.block.caption.${mode}`)}</option
            >
          {/each}
        </select>
      {/snippet}
    </Field>
    {#if inherited}
      <p class="ui-hint ui-caption-file">
        {words
          ? fill(t('admin.block.caption.inherited'), { caption: words })
          : t('admin.block.caption.noneInherited')}
      </p>
    {/if}
    <div class="ui-caption-own">
      <Field
        id="{id}-{language}"
        label={t('admin.block.caption.own')}
        {locale}
        invalid={invalid.includes(own)}
      >
        {#snippet control(attributes)}
          <textarea name={own} rows="2" {...attributes}>{values[own] ?? ''}</textarea>
        {/snippet}
      </Field>
    </div>
  </div>
{/each}
