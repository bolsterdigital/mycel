<!-- The chart block (MY-324): the chart core's figure, server-rendered HTML with inline SVG and no
     script. The title, the drawing (wide and narrow, the CSS shows one by the figure's own width),
     the table as its text alternative in a <details>, the note and the source. The core escapes
     every text and the id it gets is reduced to [a-z0-9-] (`safeId`), so the HTML is safe to set;
     colour follows the site through the role classes and `theme/blocks/chart.css`. A chart that
     does not pass the check (a revision a newer build wrote) renders nothing. -->
<script lang="ts">
  import { figureHtml } from '@mycel/chart';
  import { CHART_TOKENS } from './chart-tokens.js';
  import type { RenderBlock } from './model.js';

  let {
    block,
    anchor,
  }: {
    block: Extract<RenderBlock, { type: 'chart' }>;
    anchor?: string;
  } = $props();

  const figure = $derived(
    block.spec
      ? figureHtml(block.spec, {
          tokens: CHART_TOKENS,
          language: block.language,
          colourClasses: true,
          id: `chart-${anchor ?? block.id}`,
        })
      : null
  );
</script>

{#if figure}
  <div id={anchor} class="block chart">{@html figure}</div>
{/if}
