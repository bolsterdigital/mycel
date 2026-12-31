<script lang="ts">
  import Moment from '#lib/components/public/Moment.svelte';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
</script>

<svelte:head>
  <title>{data.title}</title>
</svelte:head>

<Moment title={data.title} lines={[data.body]} links={data.links} />
