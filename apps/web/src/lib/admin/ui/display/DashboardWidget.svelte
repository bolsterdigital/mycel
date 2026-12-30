<!-- One card of the dashboard: a heading and what it shows. Without content it shows its empty
     state, one line saying the widget comes later, so the dashboard has its shape before its data
     (decision Jaap 2026-10-29, brief edit-screen § 4). Each widget is a region named by its
     heading, so a screen reader lists the dashboard's parts. A `wide` one takes the row to itself,
     for content that makes columns of its own. Rejected: Card, whose stretched
     link, media slot and footer a widget does not use, and whose h3 sits under no h2 here. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { ui } from '../../../../i18n/index.js';

  let {
    id,
    title,
    locale,
    level = 2,
    count,
    wide = false,
    children,
  }: {
    id: string;
    title: string;
    locale: string;
    level?: 2 | 3;
    /** At the end of the heading's line, muted: "2 of 6 done". */
    count?: string | undefined;
    wide?: boolean;
    children?: Snippet | undefined;
  } = $props();
  const t = $derived(ui(locale));
</script>

<section class={['ui-widget', !children && 'empty', wide && 'wide']} aria-labelledby={id}>
  {#if count}
    <div class="head">
      {@render heading()}
      <p>{count}</p>
    </div>
  {:else}
    {@render heading()}
  {/if}
  {#if children}
    {@render children()}
  {:else}
    <p class="ui-widget-later">{t('admin.ui.widget.later')}</p>
  {/if}
</section>

{#snippet heading()}
  <svelte:element this={`h${level}`} class="ui-widget-title" {id}>{title}</svelte:element>
{/snippet}

<style>
  .wide {
    grid-column: 1 / -1;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0 var(--space-2);
  }
  .head > p {
    margin: 0;
    color: var(--color-muted-fg);
  }
</style>
