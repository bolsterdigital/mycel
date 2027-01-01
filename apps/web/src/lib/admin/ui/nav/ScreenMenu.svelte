<!-- The main navigation: behind "Menu" on a phone, always shown beside the screen from 60rem
     (theme/admin.css, `.admin-menu`). A native <details>, so the menu opens without JavaScript. On a
     phone it lies over the page (`data-over-page`: nav.js closes it with Escape and a tap beside
     it), `top` holds what stands in the bar on a wider screen and `end` what stands in the head of
     the menu there. What asks for attention in there shows as a dot on the button, with its words in
     the button's name. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from '../Icon.svelte';

  let {
    label,
    navigation,
    attention,
    top,
    end,
    children,
  }: {
    /** The word on the button. */
    label: string;
    /** The name of the navigation landmark. */
    navigation: string;
    /** What is new in the menu, in words ("Notifications 3 new"); no dot without them. */
    attention?: string | undefined;
    /** The first rows of the menu on a phone, before the navigation. */
    top: Snippet;
    /** Its last rows on a phone, after the navigation. */
    end: Snippet;
    children: Snippet;
  } = $props();
</script>

<details class="admin-menu" data-over-page>
  <summary aria-label={attention && `${label}, ${attention}`} data-attention-bell={attention && ''}
    ><Icon name="menu" />{label}{#if attention}<small class="ui-attention-dot"
      ></small>{/if}</summary
  >
  <div class="admin-menu-panel">
    <div class="admin-menu-top">{@render top()}</div>
    <nav aria-label={navigation}>{@render children()}</nav>
    {@render end()}
  </div>
</details>
