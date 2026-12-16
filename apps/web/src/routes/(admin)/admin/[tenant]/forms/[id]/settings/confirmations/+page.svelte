<script lang="ts">
  import SettingsPage from '../SettingsPage.svelte';
  import type { PageProps } from './$types';
  let { data, form }: PageProps = $props();
</script>

<SettingsPage {data} {form} notifications={false} confirmations={data.confirmations} />
