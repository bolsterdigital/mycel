<!-- The services of Dreamkit on a phone: the last rows of the menu, after the screens of the site and
     outside their landmark, all in sight without a press more. Only where the head of the menu has
     them on a wider screen (MenuHead). Rejected: that head as one more row that opens, a disclosure
     in a menu that has just been opened. -->
<script lang="ts">
  import { getShell } from '../bar/shell.js';
  import Services from './Services.svelte';
  import { ui } from '../../../../i18n/index.js';

  const read = getShell()!;
  const shell = $derived(read());
</script>

{#if shell.dreamkit}
  <div class="admin-menu-end">
    <p class="ui-navgroup-label">{ui(shell.locale)('admin.dreamkit')}</p>
    <Services locale={shell.locale} />
  </div>
{/if}
