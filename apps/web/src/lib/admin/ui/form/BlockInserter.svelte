<!-- One native block chooser at every insertion point. Grid is only its visual layout: each
     named button submits the closed type and existing placement through the document form.
     Search is an optional enhancement; without JavaScript every choice remains available.
     The site's own patterns (ADR 013 rule 4) follow as a second group of the same buttons, named
     `pattern:<id>`, so a composed block is chosen where a block is.
     Rejected: an ARIA grid, a select beside a second action, and a separate catalogue per place. -->
<script lang="ts">
  import './picker.css';
  import { onMount } from 'svelte';
  import { enhanceBlockPickers } from './block-inserter.js';
  import Icon from '../Icon.svelte';
  import type { IconName } from '../icons.js';
  import { ui } from '../../../../i18n/index.js';

  type Option = { value: string; label: string; icon: IconName; note?: string };

  let {
    id,
    place,
    label,
    locale,
    options,
    patterns = [],
    groups = [],
    action = '?/insert',
  }: {
    id: string;
    /** The existing placement, `end` or `before:<block id>`. */
    place: string;
    label: string;
    locale: string;
    options: readonly Option[];
    groups?: readonly { label: string; options: readonly Option[] }[];
    /** The site's patterns: `pattern:<id>` and the name. */
    patterns?: readonly { value: string; label: string }[];
    action?: string;
  } = $props();
  const t = $derived(ui(locale));
  onMount(enhanceBlockPickers);
</script>

<div class="ui-block-picker" data-block-picker>
  <div class="ui-field" data-type-search data-none={t('admin.block.insert.none')}>
    <label for="insert-search-{id}">{t('admin.block.insert.search')}</label>
    <input id="insert-search-{id}" type="search" autocomplete="off" disabled />
    <p class="ui-hint" role="status" data-type-count hidden></p>
  </div>
  <p class="ui-block-picker-place" id="insert-place-{id}">{label}</p>
  {#snippet choices(items: readonly Option[])}
    <div class="ui-picker-grid">
      {#each items as option (option.value)}
        <button
          class="ui-picker-option"
          type="submit"
          formaction={action}
          name="insert"
          value="{option.value}|{place}"
          aria-describedby="insert-place-{id}"
          data-block-type={option.value}
          ><Icon name={option.icon} /><span
            >{option.label}{#if option.note}<small>{option.note}</small>{/if}</span
          ></button
        >
      {/each}
    </div>
  {/snippet}
  {#each groups as group (group.label)}
    <p class="ui-block-picker-place">{group.label}</p>
    {@render choices(group.options)}
  {/each}
  {#if options.length}{@render choices(options)}{/if}
  {#if patterns.length}
    <p class="ui-block-picker-place" id="insert-patterns-{id}">{t('admin.pattern.insert.group')}</p>
    <div class="ui-picker-grid" role="group" aria-labelledby="insert-patterns-{id}">
      {#each patterns as option (option.value)}
        <button
          class="ui-picker-option"
          type="submit"
          formaction={action}
          name="insert"
          value="{option.value}|{place}"
          aria-describedby="insert-place-{id}"
          data-block-type="pattern"><Icon name="layers" /><span>{option.label}</span></button
        >
      {/each}
    </div>
  {/if}
</div>

<style>
  small {
    display: block;
    font-size: var(--step--1);
  }
</style>
