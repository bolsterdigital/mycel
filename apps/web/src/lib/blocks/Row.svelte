<!-- A row: a title, a text and at most one button beside an image, or the title beside its
     text when there is no image. Only a page in the frame layout has the room to set them side by
     side; in the reading layout, and on a narrow page, they stand under each other. The text comes
     before the image in the HTML and nothing is swapped in sight, so reading order, tab order and
     what the eye sees are one. The shape of the image is a class, because a style attribute falls
     under the CSP. The image opens no lightbox: it illustrates the text beside it, and a link
     around it would be one more stop between two rows. -->
<script lang="ts">
  import Actions from './Actions.svelte';
  import Credit from './Credit.svelte';
  import { headingTag } from './headings.js';
  import type { RenderBlock, RenderModel } from './model.js';
  import Picture from './Picture.svelte';
  import RichText from './RichText.svelte';
  import { rowShape, sizesOf } from './sizes.js';

  let {
    block,
    model,
    anchor,
    depth,
    eager,
  }: {
    block: Extract<RenderBlock, { type: 'row' }>;
    model: RenderModel;
    anchor?: string;
    depth: number;
    eager: boolean;
  } = $props();

  const image = $derived(block.image);
  const shape = $derived(image && rowShape(image));
</script>

{#snippet title()}
  <svelte:element this={headingTag(depth + 1)} class="row-title">{block.title}</svelte:element>
{/snippet}

<section
  id={anchor}
  class="block row {image ? 'row-image' : 'row-plain'}"
  class:row-wide={model.layout === 'frame'}
  class:width-wide={model.layout === 'frame'}
>
  {#if !image}{@render title()}{/if}
  <div class="row-text">
    {#if image}{@render title()}{/if}
    <RichText
      doc={block.body}
      {model}
      depth={depth + 1}
      idPrefix={block.id}
      class="rich-text row-body"
    />
    <Actions actions={block.actions} base={model.base} />
  </div>
  {#if image && shape}
    <figure class="row-media row-{shape}">
      <div class="row-box">
        <Picture {image} base={model.base} sizes={sizesOf(model.layout).row[shape]} {eager} />
      </div>
      {#if image.caption || image.credit}
        <figcaption>
          {#if image.caption}<span class="caption-text">{image.caption}</span>{/if}
          {#if image.credit}<Credit
              credit={image.credit}
              words={model.copy.credit}
              base={model.base}
            />{/if}
        </figcaption>
      {/if}
    </figure>
  {/if}
</section>
