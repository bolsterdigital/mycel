<!-- The dashboard's "Visits" widget (MY-259 PR 2): whether the site measures, and where to look.
     With a Plausible site set, a link to its dashboard; when that
     site no longer matches the primary hostname, a line that says so beside the link to the
     setting. A name that is no longer this site's counts nothing: the widget says so and links to
     the setting only, not to statistics that may be another site's. Without one, the link to switch it on. Mycel reads no visitor numbers back: that would
     need a Plausible API key per site, a secret the setting does not hold (docs/reference/analytics.md).
     Rejected: signups beside the visits (they are a result, counted from Mycel's own records, not
     something the visit counter knows: ADR 044). -->
<script lang="ts">
  import { PLAUSIBLE_ORIGIN } from '@mycel/core';
  import { fill, ui } from '../../../i18n/index.js';

  let {
    domain,
    counting,
    hostname,
    mismatch,
    base,
    locale,
  }: {
    /** The Plausible site in the setting, or null when there is none. */
    domain: string | null;
    /** Whether anything is counted there now. */
    counting: boolean;
    hostname: string | null;
    mismatch: boolean;
    base: string;
    locale: string;
  } = $props();

  const t = $derived(ui(locale));
  const settings = $derived(`${base}/site#site-analytics`);
</script>

{#if domain && !counting}
  <p>{fill(t('admin.visits.stopped'), { domain })}</p>
  <p><a href={settings}>{t('admin.visits.settings')}</a></p>
{:else if domain}
  <p>{fill(t('admin.visits.on'), { domain })}</p>
  {#if mismatch && hostname}
    <p class="muted">{fill(t('admin.visits.mismatch'), { hostname })}</p>
  {/if}
  <ul class="ui-widget-list">
    <li>
      <a href="{PLAUSIBLE_ORIGIN}/{encodeURIComponent(domain)}" rel="noopener noreferrer"
        >{t('admin.visits.open')}</a
      >
    </li>
    <li><a href={settings}>{t('admin.visits.settings')}</a></li>
  </ul>
{:else}
  <p class="ui-widget-later">{t('admin.visits.off')}</p>
  <p><a href={settings}>{t('admin.visits.setUp')}</a></p>
{/if}

<style>
  p {
    margin: 0;
  }
  .muted {
    color: var(--color-muted-fg);
  }
</style>
