<!-- The one fold of the admin (admin-patterns.md, Fold): what few people change, behind one
     press, on the spot it is about. A native <details>, so it works without JavaScript, drawn as a
     surface over the full width: a chevron that points down while it is closed, the label, and
     under it how things stand (`current`), so nobody opens it only to look. `button` is the other
     look: the summary is the screen's button for making something, and the form opens under it.
     What is neither (a row's menu, a confirmation, a block's card, the navigation) has a component
     of its own beside this one; scripts/gates/web-rules.test.mjs refuses a <details> elsewhere.
     Rejected: the browser's own triangle, which looked different on every screen, and a class per
     screen, which is how that happened. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLDetailsAttributes } from 'svelte/elements';
  import Icon from '../Icon.svelte';

  let {
    label,
    current,
    button,
    class: extra,
    children,
    ...rest
  }: Omit<HTMLDetailsAttributes, 'class'> & {
    /** What is behind it, never only "More"; the same words open and closed. */
    label: string;
    /** What holds now, in one line; it follows what is stored or filled in. Left out when there
     *  is nothing to say. */
    current?: string | undefined;
    /** The summary as a button, for a form that makes something new. */
    button?: 'primary' | 'secondary' | undefined;
    /** A hook for the screen's tests, scripts and layout, never for another look. */
    class?: string | undefined;
    children: Snippet;
  } = $props();
</script>

<details {...rest} class={[button ? 'ui-create' : 'ui-fold surface', extra]}>
  {#if button}
    <summary class="ui-button {button}">{label}</summary>
    {@render children()}
  {:else}
    <summary
      ><Icon name="chevron-down" /><span>{label}</span>{#if current}<span class="ui-fold-current"
          >{current}</span
        >{/if}</summary
    >
    <div class="ui-fold-body">{@render children()}</div>
  {/if}
</details>
