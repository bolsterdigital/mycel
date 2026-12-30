<!-- The main navigation: behind "Menu" on a phone, always shown beside the screen from 60rem
     (theme/admin.css, `.admin-menu`). A native <details>, so the menu opens without JavaScript. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from '../Icon.svelte';

  let {
    label,
    navigation,
    children,
  }: {
    /** The word on the bar. */
    label: string;
    /** The name of the navigation landmark. */
    navigation: string;
    children: Snippet;
  } = $props();
</script>

<details class="admin-menu">
  <summary><Icon name="menu" />{label}</summary>
  <nav aria-label={navigation}>{@render children()}</nav>
</details>
