<!-- Native row commands re-render the uncommitted draft through the same form. -->
<script lang="ts">
  import { Actions, Button, Fieldset } from '../ui/index.js';
  import { ui } from '../../../i18n/index.js';
  import CopyFields from './CopyFields.svelte';

  let {
    rows,
    locale,
    locales,
    optionAction,
    switched,
  }: {
    rows: { origin: string; label: Record<string, string> }[];
    locale: string;
    locales: readonly string[];
    optionAction?: string | undefined;
    switched?: string | undefined;
  } = $props();
  const t = $derived(ui(locale));
</script>

<Fieldset legend={t('admin.forms.options')}>
  <ol class="ui-menu-list">
    {#each rows as row, index}
      <li class="ui-menu-item">
        <input type="hidden" name="origin" value={row.origin} />
        <CopyFields
          id="option-{index}"
          prefix="option.{index}"
          label={t('admin.forms.optionLabel')}
          {locale}
          {locales}
          {switched}
          value={row.label}
          editable={!!optionAction}
          multiline={!optionAction}
        />
        {#if optionAction}<Actions>
            {#if index > 0}{@render step('up', index)}{/if}
            {#if index < rows.length - 1}{@render step('down', index)}{/if}
            {@render step('remove', index)}
          </Actions>{/if}
      </li>
    {/each}
  </ol>
  {#if optionAction && rows.length < 50}
    <Actions>
      <Button
        variant="secondary"
        name="optionStep"
        value="add"
        formaction={optionAction}
        formnovalidate
      >
        {t('admin.forms.addOption')}
      </Button>
    </Actions>
  {/if}
</Fieldset>

{#snippet step(command: 'up' | 'down' | 'remove', index: number)}
  {@const label =
    command === 'remove' ? t('admin.forms.removeOption') : t(`admin.forms.${command}`)}
  <Button
    variant="secondary"
    name="optionStep"
    value="{command}:{index}"
    formaction={optionAction}
    formnovalidate
    aria-label="{label}: {t('admin.forms.optionLabel')} {index + 1}">{label}</Button
  >
{/snippet}

<style>
  /* The options already sit in a fieldset. A second list inset takes room from option
     actions at large text sizes. */
  .ui-menu-list {
    padding-inline-start: 0;
  }
</style>
