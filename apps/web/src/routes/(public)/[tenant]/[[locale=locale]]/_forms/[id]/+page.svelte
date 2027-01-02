<script lang="ts">
  import Blocks from '#lib/blocks/Blocks.svelte';
  import Moment from '#lib/components/public/Moment.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const state = $derived(form ?? data.recovery);
</script>

<svelte:head>
  <title>{data.title}</title>
  {#if data.mark}<script type="module" src="/_site/paywall.js"></script>{/if}
</svelte:head>

{#if data.followed}
  <Moment title={data.title} lines={[data.body]} links={data.back ? [data.back] : []} />
  {#if data.mark}<span hidden data-paywall-mark="joined" data-key={data.mark}></span>{/if}
{:else}
  <main class="page">
    <h1>{data.title}</h1>
    <p>{data.body}</p>
    <Blocks model={data.follow!} formState={state} />
    {#if data.back}<p><a href={data.back.href}>{data.back.label}</a></p>{/if}
  </main>
{/if}
