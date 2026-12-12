<script lang="ts">
  import { ui } from '../../i18n/index.js';
  import { headingTag } from './headings.js';
  import type { RenderBlock, RenderModel } from './model.js';
  import Actions from './Actions.svelte';

  let {
    block,
    model,
    anchor,
    depth,
  }: {
    block: Extract<RenderBlock, { type: 'cta' }>;
    model: RenderModel;
    anchor?: string;
    depth: number;
  } = $props();

  // A native fragment moves focus to the reading position. The article stylesheet keeps
  // the excerpt in place as it trades the prompt for the rest of the prose.
  const resume = $derived(block.continueReading ? `cta-resume-${block.id}` : null);
  const actions = $derived(
    resume
      ? [
          ...block.actions,
          { href: `#${resume}`, label: ui(model.locale)('public.cta.continueReading') },
        ]
      : block.actions
  );
</script>

<section
  id={anchor}
  class={[
    'block cta',
    block.variant === 'card' ? 'cta-card' : 'cta-band',
    block.variant === 'highlight' && 'cta-highlight',
    `width-${block.width} align-${block.align}`,
  ]}
>
  <svelte:element this={headingTag(depth + 1)}>{block.title}</svelte:element>
  {#if block.body}<p>{block.body}</p>{/if}
  <Actions {actions} base={model.base} />
</section>
{#if resume}
  <div id={resume} class="cta-resume" tabindex="-1"></div>
{/if}
