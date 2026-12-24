<script lang="ts">
  import type { RenderImage, RenderModel } from './model.js';
  import Credit from './Credit.svelte';
  import Picture from './Picture.svelte';
  import { LIGHTBOX_SCRIPT, largerImage, lightboxAttributes } from './lightbox.js';
  import { sizesOf, type ImageLayout } from './sizes.js';

  let {
    image,
    layout,
    model,
    eager,
    anchor,
  }: {
    image: RenderImage;
    layout: ImageLayout;
    model: RenderModel;
    eager: boolean;
    /** The element id a link to this block lands on (`anchor.ts`). */
    anchor?: string;
  } = $props();

  const large = $derived(largerImage(image, layout, model.layout));
</script>

<svelte:head>
  {#if large}<script type="module" src={LIGHTBOX_SCRIPT}></script>{/if}
</svelte:head>

<figure
  id={anchor}
  class="block image {layout.startsWith('float') ? 'layout' : 'width'}-{layout}"
  {...large ? lightboxAttributes(model.copy.lightbox) : {}}
>
  <Picture
    {image}
    base={model.base}
    sizes={sizesOf(model.layout).image[layout]}
    {eager}
    {large}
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
