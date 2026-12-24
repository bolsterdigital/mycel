<!-- Several images in one block: a grid, or a row a visitor scrolls sideways with native snap points.
     No script for the layout, so nothing to fail; the row is a focusable region, because a keyboard
     has no other way to scroll it. Every image with an alt is a link to its larger file, which the
     lightbox opens with its arrows through this gallery. Nothing left to show: nothing. -->
<script lang="ts">
  import type { RenderBlock, RenderModel } from './model.js';
  import Credit from './Credit.svelte';
  import Picture from './Picture.svelte';
  import { sizesOf } from './sizes.js';
  import { LIGHTBOX_SCRIPT, largerImage, lightboxAttributes } from './lightbox.js';

  let {
    block,
    model,
    anchor,
  }: { block: Extract<RenderBlock, { type: 'gallery' }>; model: RenderModel; anchor?: string } =
    $props();

  const { gallery } = $derived(sizesOf(model.layout));
  const sizes = $derived(block.variant === 'row' ? gallery.row : gallery.grid[block.width]);
  const opens = $derived(block.images.some((image) => largerImage(image, 'gallery')));
</script>

<svelte:head>
  {#if opens}<script type="module" src={LIGHTBOX_SCRIPT}></script>{/if}
</svelte:head>

{#snippet items()}
  {#each block.images as image, i (i)}
    <li>
      <figure>
        <Picture
          {image}
          base={model.base}
          {sizes}
          large={largerImage(image, 'gallery')}
          enlarge={model.copy.lightbox.enlarge}
        />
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
    </li>
  {/each}
{/snippet}

{#if block.images.length}
  <section
    id={anchor}
    class="block gallery gallery-{block.variant} width-{block.width}"
    {...opens ? lightboxAttributes(model.copy.lightbox) : {}}
  >
    {#if block.variant === 'row'}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex: a scrolling region must be reachable by keyboard (axe scrollable-region-focusable) -->
      <ul class="gallery-list" tabindex="0" aria-label={model.copy.galleryRow}>
        {@render items()}
      </ul>
    {:else}
      <ul class="gallery-list">
        {@render items()}
      </ul>
    {/if}
  </section>
{/if}
