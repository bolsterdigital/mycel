<!-- The numbers in the dashboard's "Visits" widget (ADR 044 rule 10): a link to the visits screen,
     and with JavaScript today and yesterday in one sentence above it, or why there is no answer.
     The dashboard does not ask the counter itself: `analytics.visit.get` waits for it inside its
     transaction, up to four seconds, and that would hold up every other widget. So the script
     fetches the visits screen after the dashboard stands and copies its one sentence
     (`static/_admin/visits-brief.js`). Without JavaScript the link is the whole path. A fetch that
     fails leaves the link and writes nothing: a missing number is not a zero.
     Rejected: a streamed promise in the load (the admin renders on the server only, so nothing
     would resolve it in the browser), and an iframe (a page in a page, with its own focus order
     and a height nobody knows). -->
<script lang="ts">
  import AdminScript from '../trusted/AdminScript.svelte';
  import { ui } from '../../../i18n/index.js';

  let { base, locale }: { base: string; locale: string } = $props();
  const t = $derived(ui(locale));
</script>

<p data-visits-from="{base}/bezoek?days=7" hidden></p>
<p><a href="{base}/bezoek">{t('admin.visits.view')}</a></p>
<AdminScript src="/_admin/visits-brief.js" />

<style>
  p {
    margin: 0;
  }
</style>
