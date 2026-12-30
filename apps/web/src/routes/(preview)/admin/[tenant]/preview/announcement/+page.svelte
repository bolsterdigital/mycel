<!-- The bar alone, or why there is none yet. It is a picture of what visitors get, so it is `inert`:
     its link would take the frame to the site. The sentences for the form are hidden here, each
     under the name of its place there (`announcement-preview.js`). -->
<script lang="ts">
  import SiteAnnouncement from '#lib/components/SiteAnnouncement.svelte';
  import { ui } from '../../../../../../i18n/index.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();
  const t = $derived(ui(data.admin));
</script>

<svelte:head>
  {#each data.theme.preload as font (font)}
    <link rel="preload" href={font} as="font" type="font/woff2" crossorigin="anonymous" />
  {/each}
  <link rel="stylesheet" href={data.theme.href} />
  <title>{t('admin.announcement.preview')}</title>
</svelte:head>

<div data-bar>
  {#if data.bar}
    <div inert><SiteAnnouncement bar={data.bar} locale={data.locale} /></div>
  {:else}
    <p class="preview-note" lang={data.admin}>
      {data.facts.warning ?? t('admin.announcement.preview.choose')}
    </p>
  {/if}
</div>
<div hidden lang={data.admin}>
  {#each Object.entries(data.facts) as [name, words] (name)}<p data-fact={name}>{words}</p>{/each}
</div>
