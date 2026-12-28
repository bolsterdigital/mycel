<!-- The box that selects one row of a table, or every row from the heading of its column: a
     column of its own, so a row stays one line (admin-patterns.md, Page order). What the box
     selects is said to a screen reader only: its place in the row says it to the eye. The label
     fills the cell around the box, so the target is a full 44 CSS px while the box stays small.
     `children` holds what posts along with the row, such as the revision it was read at.
     Rejected: the label as visible text under the title, which made every row three lines. -->
<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    id,
    name,
    value,
    form,
    label,
    children,
  }: {
    id: string;
    name: string;
    value: string;
    /** The form outside the table that the box belongs to: no form can wrap rows. */
    form: string;
    label: string;
    children?: Snippet;
  } = $props();
</script>

<div class="ui-choice ui-row-select">
  <input type="checkbox" {id} {name} {value} {form} />
  <label for={id}><span class="ui-visually-hidden">{label}</span></label>
  {#if children}{@render children()}{/if}
</div>
