<!-- A data table with a caption, sortable through links: the server sorts, so sorting works
     without JavaScript and the order is in the URL. The sorted column carries aria-sort; the
     arrow is decoration. On a narrow screen the table scrolls inside its own focusable region,
     never the page (WCAG 1.4.10 allows two-dimensional tables to scroll). `hideCaption` keeps the
     caption for screen readers only, for a table whose caption repeats the visible heading above
     it (#87). `stack` is for a table whose rows are records rather than figures (the members,
     #101): below 36rem each row becomes a block and a cell with `data-label` shows its column
     heading, so nothing scrolls sideways at 320 CSS px. Every table stands in a
     white card with small muted column headings; inside a settings section or a group of fields,
     which has an outline already, the card falls away (table.css). Rejected: the card as a choice
     per screen, which left a third of the tables without one. `level` sets the cells of a
     row on one baseline, for rows that hold a link or a badge beside plain words: a link is as
     tall as a target, and from the top its words would sit lower than the cell next to it. -->
<script lang="ts">
  import '../table.css';
  import type { Snippet } from 'svelte';

  type Dir = 'asc' | 'desc';

  let {
    id,
    caption,
    hideCaption = false,
    stack = false,
    level = false,
    columns,
    sort,
    sortHref,
    rows,
  }: {
    id: string;
    caption: string;
    /** The caption repeats the heading above the table: visually hidden, still the table's name. */
    hideCaption?: boolean;
    /** Rows become blocks on a narrow screen; label a cell with `data-label`. */
    stack?: boolean;
    /** The cells of a row share a baseline instead of a top edge. */
    level?: boolean;
    columns: readonly {
      key: string;
      label: string;
      sortable?: boolean;
      numeric?: boolean;
      /** A class on the heading, for a column the screen shows only at some widths. */
      class?: string;
    }[];
    sort?: { key: string; dir: Dir } | undefined;
    /** The link that sorts by `key` in `dir`; required when a column is sortable. */
    sortHref?: ((key: string, dir: Dir) => string) | undefined;
    /** The <tr> elements of the body. */
    rows: Snippet;
  } = $props();

  const ariaSort = (key: string) =>
    sort?.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined;
  const next = (key: string): Dir => (sort?.key === key && sort.dir === 'asc' ? 'desc' : 'asc');
</script>

<!-- A region that can scroll must be reachable by keyboard (axe scrollable-region-focusable). -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="ui-table-scroll" role="region" aria-labelledby="{id}-caption" tabindex="0">
  <table class={['ui-table', stack && 'stack', level && 'level']} {id}>
    <caption id="{id}-caption" class={[hideCaption && 'ui-visually-hidden']}>{caption}</caption>
    <thead>
      <tr>
        {#each columns as column (column.key)}
          <th
            scope="col"
            aria-sort={ariaSort(column.key)}
            class={[column.numeric && 'numeric', column.class]}
          >
            {#if column.sortable && sortHref}
              <a href={sortHref(column.key, next(column.key))}
                >{column.label}<span class="ui-sort" aria-hidden="true"
                  >{sort?.key === column.key ? (sort.dir === 'asc' ? '↑' : '↓') : '↕'}</span
                ></a
              >
            {:else}
              {column.label}
            {/if}
          </th>
        {/each}
      </tr>
    </thead>
    <tbody>{@render rows()}</tbody>
  </table>
</div>
