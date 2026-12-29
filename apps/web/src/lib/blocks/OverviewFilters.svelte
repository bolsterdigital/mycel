<!-- Native GET controls put the current selection in the address and work without a client bundle. -->
<script lang="ts">
  import type { RenderOverviewFilters } from './overview-filters.js';
  import { withBase } from './rich-text.js';

  let { filters, base }: { filters: RenderOverviewFilters; base: string } = $props();
  const action = $derived(withBase(base, filters.action));
</script>

<form class="overview-filters" method="GET" {action}>
  <fieldset>
    <legend>{filters.legend}</legend>
    {#each filters.fields as field (field.name)}
      <label>
        {field.label}
        <select name={field.name}>
          <option value="" selected={!field.selected}>{filters.any}</option>
          {#each field.options as option (option.value)}
            <option value={option.value} selected={field.selected === option.value}>
              {option.label}
            </option>
          {/each}
        </select>
      </label>
    {/each}
  </fieldset>
  <div class="actions filter-actions">
    <button class="button" type="submit">{filters.apply}</button>
    {#if filters.active}<a class="button secondary" href={action}>{filters.clear}</a>{/if}
  </div>
</form>
<p>{filters.results}</p>

<style>
  .overview-filters {
    display: grid;
    gap: var(--space-3);
    margin-block-end: var(--space-3);
  }

  fieldset {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
    gap: var(--space-3);
    min-inline-size: 0;
    padding: 0;
    border: 0;
  }

  legend {
    font-weight: 700;
    margin-block-end: var(--space-2);
  }

  label {
    display: grid;
    align-content: end;
    gap: var(--space-1);
    min-inline-size: 0;
  }

  select {
    inline-size: 100%;
    min-block-size: var(--tap);
    padding: 0.375em;
    border: 2px solid var(--color-muted-fg);
    border-radius: var(--radius-control, var(--radius));
    background: var(--color-body-bg);
    color: var(--color-body-fg);
    font: inherit;
  }

  .filter-actions {
    margin-block-start: 0;
  }

  .filter-actions > .button {
    hyphens: none;
  }
</style>
