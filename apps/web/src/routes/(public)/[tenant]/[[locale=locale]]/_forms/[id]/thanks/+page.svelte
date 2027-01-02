<script lang="ts">
  import Moment from '#lib/components/public/Moment.svelte';
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
</script>

<svelte:head>
  <title>{data.title}</title>
  {#if data.mark}<script type="module" src="/_site/paywall.js"></script>{/if}
</svelte:head>

<Moment title={data.title} lines={data.lines} links={data.links} />
{#if data.mark}<span hidden data-paywall-mark="joined" data-key={data.mark}></span>{/if}
