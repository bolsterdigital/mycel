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
    readingSupport = false,
  }: {
    block: Extract<RenderBlock, { type: 'cta' }>;
    model: RenderModel;
    anchor?: string;
    depth: number;
    readingSupport?: boolean;
  } = $props();

  // A native fragment moves focus to the reading position. The article stylesheet keeps
  // the excerpt in place as it trades the prompt for the rest of the prose.
  const resume = $derived(block.continueReading ? `cta-resume-${block.id}` : null);
  const readingAction = $derived(
    resume ? { href: `#${resume}`, label: ui(model.locale)('public.cta.continueReading') } : null
  );
  const actions = $derived(readingAction ? [...block.actions, readingAction] : block.actions);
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
  {#if readingSupport && readingAction}
    <!-- At narrow widths the dismiss link sits next to the excerpt. A tall subscription
         pitch must not move this action below the passage the reader is about to resume. -->
    <a class="button secondary reading-compact-action" href={readingAction.href}
      >{readingAction.label}</a
    >
  {/if}
  <svelte:element this={headingTag(depth + 1)}>{block.title}</svelte:element>
  {#if block.body}<p>{block.body}</p>{/if}
  <Actions {actions} base={model.base} />
</section>
{#if resume}
  <div id={resume} class="cta-resume" tabindex="-1"></div>
{/if}
