<!-- A moment in a list, a log or a line of status: what the eye reads is short ("3 days ago"), and
     the whole date and time is there for a pointer (`title`) and, as hidden words, for a screen
     reader. A `title` alone reaches neither touch nor a keyboard. Rejected: a button per date; the
     item's own screen has the precise one. `at` comes from `lib/admin/format.ts`. -->
<script lang="ts">
  import type { When } from '../../format.js';

  let { at }: { at: When } = $props();
</script>

<time datetime={at.iso} title={at.full}
  ><span aria-hidden="true">{at.text}</span><span class="ui-visually-hidden">{at.full}</span></time
>

<style>
  /* Holds the hidden words: without it they would stand outside a table that scrolls. */
  time {
    position: relative;
  }
</style>
