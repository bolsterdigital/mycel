<!-- The dashboard's "Visits" widget (MY-259 PR 2): whether the site measures, and the way to the
     setting. Under which name it counts is the host's (ADR 044 rule 9): on without a connection,
     or with a name that is no longer this site's, counts nothing, and the widget says so; why there
     is no connection is in the sentence of VisitBrief and on the settings screen.
     Rejected: signups beside the visits (they are a result, counted from Mycel's own records, not
     something the visit counter knows: ADR 044), and a link to Plausible (the connected site is in
     an account of the host's; the numbers are on the visits screen, VisitBrief). -->
<script lang="ts">
  import { fill, ui } from '../../../i18n/index.js';

  let {
    on,
    site,
    counting,
    base,
    locale,
  }: {
    /** Whether an administrator switched measurement on. */
    on: boolean;
    /** The name the host connected in the visit counter, or null. */
    site: string | null;
    /** Whether anything is counted there now. */
    counting: boolean;
    base: string;
    locale: string;
  } = $props();

  const t = $derived(ui(locale));
  const settings = $derived(`${base}/site#site-analytics`);
</script>

{#if on}
  <p>
    {site === null
      ? t('admin.visits.waiting')
      : fill(t(counting ? 'admin.visits.on' : 'admin.visits.stopped'), { domain: site })}
  </p>
  <p><a href={settings}>{t('admin.visits.settings')}</a></p>
{:else}
  <p class="ui-widget-later">{t('admin.visits.off')}</p>
  <p><a href={settings}>{t('admin.visits.setUp')}</a></p>
{/if}

<style>
  p {
    margin: 0;
  }
</style>
