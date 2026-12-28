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
     tall as a target, and from the top its words would sit lower than the cell next to it.
     A list of work keeps its first row high on the screen (admin-patterns.md, Page order): how
     many rows there are (`count`) and what changes the view (`tools`, such as the choice of
     columns) share the line of the column headings, at the end of the first heading, and
     `select` gives the boxes that pick rows a column of their own, with "all" in its heading.
     Rejected: a line of its own above the table for count and tools, which costs every list a
     row, and the count in the last heading, which a narrow table hides with its column. The
     count is drawn for the eye and describes the region for a screen reader, so it is no part
     of the name of its column. -->
<script lang="ts">
  import '../table.css';
  import type { Snippet } from 'svelte';
  import RowSelect from '../list/RowSelect.svelte';

  type Dir = 'asc' | 'desc';

  let {
    id,
    caption,
    hideCaption = false,
    stack = false,
    level = false,
    select,
    count,
    tools,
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
    /** The box in the heading of the first column that selects every row; rows bring their own. */
    select?: { id: string; name: string; value: string; form: string; label: string } | undefined;
    /** How many rows the list holds, in words, at the end of the first heading. */
    count?: string | undefined;
    /** What changes the view of the list, after the count: buttons, never a form. */
    tools?: Snippet;
    columns: readonly {
      key: string;
      label: string;
      sortable?: boolean;
      numeric?: boolean;
      /** A moment: at the end of its cell and muted; give the cells `class="time"` too. */
      time?: boolean;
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
<div
  class="ui-table-scroll"
  role="region"
  aria-labelledby="{id}-caption"
  aria-describedby={count ? `${id}-count` : undefined}
  tabindex="0"
>
  <table class={['ui-table', stack && 'stack', level && 'level']} {id}>
    <caption id="{id}-caption" class={[hideCaption && 'ui-visually-hidden']}>{caption}</caption>
    <thead>
      <tr>
        {#if select}<th scope="col" class="ui-table-select"><RowSelect {...select} /></th>{/if}
        {#each columns as column, i (column.key)}
          <th
            scope="col"
            aria-sort={ariaSort(column.key)}
            class={[
              column.numeric && 'numeric',
              column.time && 'time',
              i === 0 && (count || tools) && 'ui-table-lead',
              column.class,
            ]}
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
            {#if i === 0 && (count || tools)}
              <span class="ui-table-tools">
                {#if count}<span class="ui-table-count" id="{id}-count" aria-hidden="true"
                    >{count}</span
                  >{/if}
                {#if tools}{@render tools()}{/if}
              </span>
            {/if}
          </th>
        {/each}
      </tr>
    </thead>
    <tbody>{@render rows()}</tbody>
  </table>
</div>
