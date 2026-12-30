<!-- The filters of a list (admin-patterns.md, Filter bar): one wrapping row without a frame, a
     small label above each field, the fields used most in sight and the rest behind `more`, then
     the button. A GET form, so it filters without JavaScript and the filter is in the address;
     `keep` carries what the form must not forget (the kind of list, its order). The button is
     secondary: the screen's one filled button creates something. "Clear" shows only while a
     filter is on. Rejected: the markup per route, which gave five lists five filter forms. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import Actions from '../display/Actions.svelte';
  import Button from '../display/Button.svelte';
  import Fold from '../fold/Fold.svelte';

  let {
    label,
    keep = [],
    more,
    submit,
    clear,
    children,
  }: {
    /** Names the search landmark. */
    label: string;
    keep?: readonly (readonly [string, string])[];
    /** The filters used less: behind a fold that stays open while one of them is on. */
    more?: { label: string; open: boolean; fields: Snippet } | undefined;
    submit: string;
    clear?: { href: string; label: string } | undefined;
    children: Snippet;
  } = $props();
</script>

<form method="get" role="search" class="ui-filter-bar" aria-label={label}>
  {#each keep as [name, value] (name)}<input type="hidden" {name} {value} />{/each}
  {@render children()}
  {#if more}
    <Fold class="ui-filter-more" label={more.label} open={more.open}>
      <div class="ui-filter-more-fields">{@render more.fields()}</div>
    </Fold>
  {/if}
  <Actions>
    <Button variant="secondary">{submit}</Button>
    {#if clear}<Button variant="link" href={clear.href}>{clear.label}</Button>{/if}
  </Actions>
</form>
