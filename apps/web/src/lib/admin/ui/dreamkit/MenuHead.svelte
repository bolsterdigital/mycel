<!-- The head of the admin's menu, from 60rem, as high as the bar beside it: the name of the product,
     which leads to the list of sites. An installation of Dreamkit itself turns on
     `ADMIN_DREAMKIT_MENU` (docs/reference/platform-api.md) and has there the menu that each of its
     services has: the other services, and this one as the last row, which leads to that same list.
     A native <details>, so it opens without JavaScript. Its panel lies over the page
     (`data-over-page`: nav.js closes it with Escape and when the work goes on beside it), which asks
     that the panel is its last child. On a phone there is no head: MenuEnd.
     Rejected: that menu for everybody. Who runs the software without Dreamkit has no project, guide
     or question at those addresses. -->
<script lang="ts">
  import brand from '#lib/assets/dreamkit-icon.svg';
  import { getShell } from '../bar/shell.js';
  import Services from './Services.svelte';
  import { ui } from '../../../../i18n/index.js';
  import './dreamkit-menu.css';

  const read = getShell()!;
  const shell = $derived(read());
  const t = $derived(ui(shell.locale));
</script>

{#if shell.dreamkit}
  <details class="dreamkit-menu" data-over-page>
    <summary class="dreamkit-menu__trigger"
      ><span class="dreamkit-menu__grid" aria-hidden="true"></span><span>{t('admin.dreamkit')}</span
      ></summary
    >
    <Services locale={shell.locale} />
  </details>
{:else}
  <a class="admin-brand" href="/admin?all"
    ><img src={brand} alt="" width="24" height="24" /><span>{t('admin.shell.brand')}</span></a
  >
{/if}
