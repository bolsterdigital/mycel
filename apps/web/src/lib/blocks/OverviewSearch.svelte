<!-- The field above a newsletter's archive, in the site search's form (search.css), and what a
     question found. The sentence is plain text above the list: the page was loaded for it, so a
     live region would say it twice. -->
<script lang="ts">
  import type { RenderOverviewSearch } from './overview-search.js';
  import { withBase } from './rich-text.js';

  let { search, base, id }: { search: RenderOverviewSearch; base: string; id: string } = $props();
  const action = $derived(withBase(base, search.action));
</script>

<search>
  <form class="search-form" method="get" {action}>
    <label for="q-{id}">{search.label}</label>
    <div class="search-row">
      <input
        id="q-{id}"
        name="q"
        type="search"
        value={search.question}
        maxlength={search.maxlength}
        autocomplete="off"
        enterkeyhint="search"
      />
      <button type="submit" class="button">{search.submit}</button>
    </div>
  </form>
</search>
{#if search.results}
  <p class="overview-found">{search.results} <a href={action}>{search.all}</a></p>
{/if}

<style>
  search {
    display: block;
    margin-block-end: var(--space-2);
  }
  button {
    hyphens: none;
  }
  .overview-found {
    overflow-wrap: break-word;
  }
</style>
