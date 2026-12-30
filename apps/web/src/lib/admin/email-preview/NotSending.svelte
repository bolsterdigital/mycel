<!-- Why this site can send nothing to a list now, above a screen that sets such mail up, and what
     that means there. A standing note rather than the answer to an action, so no live region. -->
<script lang="ts">
  import { Notice } from '#lib/admin/ui/index.js';
  import { ui, type UiKey } from '../../../i18n/index.js';

  let {
    why,
    means,
    locale,
  }: {
    /** The reason, in the words every such screen uses; null when the site can send. */
    why: UiKey | null;
    /** What happens to the mail of this screen meanwhile. */
    means?: UiKey;
    locale: string;
  } = $props();
  const t = $derived(ui(locale));
</script>

{#if why}
  <Notice tone="warning" live={false}>
    <p>{t(why)}</p>
    {#if means}<p>{t(means)}</p>{/if}
  </Notice>
{/if}
