<!-- The bar over an ordinary admin screen (admin-patterns.md, Bar): its two ends with nothing
     between them. An edit screen has the same bar with its own actions in the middle (ItemBar). On a
     phone the row with the site's name and Menu takes its place, and MenuTop holds the rest. -->
<script lang="ts">
  import BarEnd from './BarEnd.svelte';
  import BarStart from './BarStart.svelte';
</script>

<header class="admin-bar"><BarStart /><BarEnd /></header>
