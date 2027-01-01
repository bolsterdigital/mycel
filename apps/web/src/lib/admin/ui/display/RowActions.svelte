<!-- The actions of one table row: a row of whole buttons in a column of their
     own where the table has room, one menu in the cell of the title where it has not, the one
     cell a phone shows without scrolling the table. In a list of work the menu's label stands at
     the end of the title's line, so a row stays one line (row-actions.css). The route renders both and the table's width picks one in CSS
     (row-actions.css; `.ui-table-scroll` is the container, and the width follows how many actions
     a row holds), so it works without JavaScript and follows the text size: at 200% the menu takes
     over. The row of buttons shows on hover and focus and always
     on a screen without hover. The menu opens in place: a popup would be cut off by the table's
     own scrolling. Rejected: the menu at every width (one more click for what the row is for), and
     one element restyled per width (a closed <details> hides its content in older browsers,
     whatever the CSS says). -->
<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    menu,
    name,
    shown = false,
    children,
  }: {
    /** The menu's label; without it, the row of buttons. */
    menu?: string | undefined;
    /** What the row is about, heard after the menu's label: fifty rows are not fifty "Actions". */
    name?: string | undefined;
    /** Without waiting for the pointer, on a list that is there for these actions. */
    shown?: boolean;
    children: Snippet;
  } = $props();
</script>

{#if menu}
  <details class="ui-row-menu ui-fold">
    <summary class="ui-button link" aria-label={name ? `${menu}: ${name}` : undefined}
      >{menu}</summary
    >
    <div class="ui-row-actions">{@render children()}</div>
  </details>
{:else}
  <div class={['ui-row-actions inline', shown && 'shown']}>{@render children()}</div>
{/if}
