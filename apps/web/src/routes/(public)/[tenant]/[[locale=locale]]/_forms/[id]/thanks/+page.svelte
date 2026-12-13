<script lang="ts">
  import type { PageProps } from './$types';
  let { data }: PageProps = $props();
</script>

<svelte:head>
  <title>{data.title}</title>
</svelte:head>

<main class="page">
  <h1>{data.title}</h1>
  {#if data.message}<p class="form-confirmation">{data.message}</p>{/if}
  <p><a href={data.back.href}>{data.back.label}</a></p>
</main>

<style>
  .form-confirmation {
    white-space: pre-line;
  }
</style>
