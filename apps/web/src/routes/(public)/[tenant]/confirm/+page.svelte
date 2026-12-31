<!-- The confirm page: a pending link shows one native form with one button (ADR 009: no
     JavaScript needed); every other state is a plain message. A refused post (the site was
     suspended meanwhile) shows its answer in place of the page. -->
<script lang="ts">
  import Moment from '#lib/components/public/Moment.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  const shown = $derived(form ?? data);
</script>

<svelte:head>
  <title>{shown.title}</title>
</svelte:head>

<Moment title={shown.title} lines={[shown.body]} links={form ? [] : data.links}>
  {#if !form && data.confirm}
    <form method="post" action={data.confirm.action}>
      <input type="hidden" name="token" value={data.confirm.token} />
      <button type="submit" class="button">{data.confirm.label}</button>
    </form>
  {/if}
</Moment>
