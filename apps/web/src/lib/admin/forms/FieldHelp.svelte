<!-- Native radio choices distinguish an omitted translation from an explicit empty string.
     Suggestion commands round-trip the whole draft without saving the definition. -->
<script lang="ts">
  import { ui } from '../../../i18n/index.js';
  import { Actions, Button, Choices, Field } from '../ui/index.js';
  let {
    locale,
    locales,
    fallback,
    stored,
    posted,
    action,
    url,
  }: {
    locale: string;
    locales: readonly string[];
    fallback: string;
    stored: Record<string, string> | undefined;
    posted: Record<string, string> | undefined;
    action: string;
    url: boolean;
  } = $props();
  const t = $derived(ui(locale));
  function copy(lang: string) {
    return posted?.['help.' + lang] ?? stored?.[lang] ?? '';
  }
  function mode(lang: string) {
    return (
      posted?.['helpMode.' + lang] ??
      (stored?.[lang]
        ? 'own'
        : stored?.[lang] === undefined && lang !== fallback
          ? 'inherit'
          : 'none')
    );
  }
  const source = $derived(mode(fallback) === 'own' ? copy(fallback) : '');
</script>

{#each locales as lang (lang)}
  {@const suggestion = url && /^(nl|en)(-|$)/.test(lang) ? ui(lang)('admin.forms.linkExample') : ''}
  {@const previous = posted?.['previousHelp.' + lang]}
  <div class="ui-fields help" id="help-{lang}" tabindex="-1">
    <Choices
      {locale}
      id="help-mode-{lang}"
      name="helpMode.{lang}"
      legend="{t('admin.forms.help')} ({lang})"
      selected={[mode(lang)]}
      options={[
        ...(lang === fallback
          ? []
          : [{ value: 'inherit', label: t('admin.forms.inheritHelp') + ' (' + fallback + ')' }]),
        { value: 'own', label: t('admin.forms.ownHelp') },
        { value: 'none', label: t('admin.forms.noHelp') },
      ]}
    />
    {#if lang !== fallback}
      <p class="source">
        {t('admin.forms.sourceHelp')} ({fallback}):
        <span lang={fallback}>{source || t('admin.forms.noHelp')}</span>
      </p>
    {/if}
    <div class="own">
      <Field
        {locale}
        id="edit-help-{lang}"
        label="{t('admin.forms.ownHelp')} ({lang})"
        name="help.{lang}"
        value={copy(lang)}
      >
        {#snippet control(attrs)}<textarea {...attrs} name="help.{lang}" rows="3" {lang}
            >{copy(lang)}</textarea
          >{/snippet}
      </Field>
    </div>
    {#if suggestion}
      <p>{t('admin.forms.suggestion')} ({lang}): <span {lang}>{suggestion}</span></p>
      {#if previous !== undefined}
        <input type="hidden" name="previousHelp.{lang}" value={previous} />
        <input type="hidden" name="previousMode.{lang}" value={posted?.['previousMode.' + lang]} />
      {/if}
      <Actions>
        {#if previous === undefined}
          <Button
            variant="secondary"
            name="applyHelp"
            value={lang}
            formaction="{action}#help-{lang}">{t('admin.forms.applyHelp')} ({lang})</Button
          >
        {:else}
          <Button
            variant="secondary"
            name="restoreHelp"
            value={lang}
            formaction="{action}#help-{lang}">{t('admin.forms.restoreHelp')} ({lang})</Button
          >
        {/if}
      </Actions>
    {/if}
  </div>
{/each}
<Actions>
  <Button variant="secondary" name="previewHelp" value="show" formaction="{action}#help-preview"
    >{t('admin.forms.showHelp')}</Button
  >
</Actions>
{#if posted?.previewHelp}
  <div id="help-preview" tabindex="-1">
    {#each locales as lang (lang)}
      {@const example = mode(lang) === 'inherit' ? source : mode(lang) === 'own' ? copy(lang) : ''}
      <p>
        {t('admin.forms.help')} ({lang}): {#if example}<span
            lang={mode(lang) === 'inherit' ? fallback : lang}>{example}</span
          >{:else}{t('admin.forms.noHelp')}{/if}
      </p>
    {/each}
  </div>
{/if}

<style>
  .help {
    overflow-wrap: anywhere;
  }
  .help:has(:global(input[value='none']:checked), :global(input[value='inherit']:checked)) .own,
  .help:has(:global(input[value='none']:checked), :global(input[value='own']:checked)) .source {
    display: none;
  }
  .help :global(.ui-choice label) {
    display: flex;
    align-items: center;
    min-block-size: var(--tap);
    hyphens: none;
  }
  textarea {
    field-sizing: content;
    min-block-size: 4lh;
  }
</style>
