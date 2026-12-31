<!-- The line under the bar while the site is not public: every screen says so (ADR 047). The way in
     is the bar's own link to the site, which arranges the view pass. -->
<script lang="ts">
  import Notice from '../feedback/Notice.svelte';
  import { getShell } from './shell.js';
  import { ui } from '../../../../i18n/index.js';

  const read = getShell();
  const shell = $derived(read?.());
</script>

{#if shell?.closed}
  {@const t = ui(shell.locale)}
  <section class="admin-closed-site" aria-label={t('admin.closed.label')}>
    <Notice live={false}><p>{t('admin.closed.line')}</p></Notice>
  </section>
{/if}
