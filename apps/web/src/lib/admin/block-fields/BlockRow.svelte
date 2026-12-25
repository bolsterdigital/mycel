<!-- A row at rest: its words beside its image, or its title beside its text without one, as
     a wide page sets them. The image stands in the box it gets beside a text of the advised length
     (block-row.css), the tightest crop most readers see, so a face that falls outside is seen here
     and not after publication; the focal point or another image mends it. Under it, when the text
     is short or long for what stands beside it, one line of advice that follows the typing
     (static/_admin/row-length.js) and refuses nothing. Rejected: a crop to choose per block (one
     more row that can look wrong) and the advice in the card's head, where "not ready" stands. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import { ROW_WORDS, rowLength, type RowLengthMessage } from '@mycel/core';
  import type { TextRest } from '#lib/server/content/content-blocks.js';
  import { renderedHtml } from '../trusted/rendered-html.js';
  import { fill, ui, type UiKey } from '../../../i18n/index.js';

  let {
    view,
    picture,
    wide,
    locale,
  }: {
    view: Extract<TextRest, { kind: 'row' }>;
    /** The image in its box; absent when the row has none. */
    picture?: Snippet | undefined;
    /** The page sets a row side by side; elsewhere no length is out of proportion. */
    wide: boolean;
    locale: string;
  } = $props();
  const t = $derived(ui(locale));
  const COPY: Record<RowLengthMessage, UiKey> = {
    'content.row.few-beside-image': 'admin.block.row.fewBesideImage',
    'content.row.few-beside-title': 'admin.block.row.fewBesideTitle',
    'content.row.many-beside-image': 'admin.block.row.manyBesideImage',
  };
  const advice = $derived(rowLength(view.words, !!picture));
</script>

{#snippet title()}
  <p class="ui-block-text-heading" data-rest-from={view.titleFrom}>{view.title}</p>
{/snippet}

<div class="ui-block-row">
  {#if !picture}<div class="ui-block-text">{@render title()}</div>{/if}
  <div class="ui-block-text">
    {#if picture}{@render title()}{/if}
    <div class="ui-block-text-prose" data-rest-prose={view.proseFrom}>
      {@html renderedHtml(view.html)}
    </div>
    <div class="ui-block-text-actions">
      <span class="ui-block-text-action" data-rest-from={view.action.from}>{view.action.label}</span
      >
    </div>
  </div>
  {@render picture?.()}
</div>
{#if wide}
  <p
    class="ui-hint ui-block-row-advice"
    data-row-length={view.proseFrom}
    data-image={view.imageFrom}
    data-min={ROW_WORDS.min}
    data-max={ROW_WORDS.max}
    data-few-beside-image={t(COPY['content.row.few-beside-image'])}
    data-few-beside-title={t(COPY['content.row.few-beside-title'])}
    data-many-beside-image={t(COPY['content.row.many-beside-image'])}
    hidden={!advice}
  >
    {advice ? fill(t(COPY[advice]), { words: view.words }) : ''}
  </p>
{/if}
