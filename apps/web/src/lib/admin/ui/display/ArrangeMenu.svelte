<!-- The menu of one entry in a list the editor arranges with buttons (a card of the action row, a
     photo of a gallery): earlier, later and remove, whole buttons that submit the form to its
     `arrange` action, which shows it again with nothing saved. It opens in its card, under its
     button, not over it: a panel laid over the card ran past the viewport at 320 px and 200% text.
     After a move `focus` names the button that did it, so the menu is open again with the focus
     there, also without JavaScript. Styles: row-editor.css. Rejected: the drag handle as the only
     way (not for a keyboard, a switch or a screen reader) and arrows without words. -->
<script lang="ts">
  import Icon from '../Icon.svelte';

  let {
    action,
    list,
    index,
    count,
    label,
    words,
    kept,
    focus,
  }: {
    /** The form action every button posts to. */
    action: string;
    /** The form name of the list, and the entry's place and number of entries in it. */
    list: string;
    index: number;
    count: number;
    /** What the menu's button says to a screen reader: which entry it is about. */
    label: string;
    words: { more: string; earlier: string; later: string; remove: string };
    /** Why the entry cannot go: said instead of the button. */
    kept?: string | undefined;
    focus?: 'earlier' | 'later' | undefined;
  } = $props();
</script>

{#snippet step(
  move: 'earlier' | 'later' | 'remove',
  icon: 'arrow-left' | 'arrow-right' | 'trash-2'
)}
  <!-- svelte-ignore a11y_autofocus (the page was asked for by this button: its focus returns) -->
  <button
    class={[move === 'remove' && 'danger']}
    type="submit"
    formaction={action}
    formnovalidate
    name="arrange"
    value="{list}|{move}|{index}"
    autofocus={focus === move}><Icon name={icon} />{words[move]}</button
  >
{/snippet}

<details class="ui-row-more" open={!!focus}>
  <summary aria-label={label}><Icon name="ellipsis" /><span>{words.more}</span></summary>
  <div class="ui-row-more-menu">
    {#if index > 0}{@render step('earlier', 'arrow-left')}{/if}
    {#if index < count - 1}{@render step('later', 'arrow-right')}{/if}
    {#if kept}<p class="ui-hint">{kept}</p>{:else}{@render step('remove', 'trash-2')}{/if}
  </div>
</details>
