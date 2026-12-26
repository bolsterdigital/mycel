<!-- Several images in one block: a grid that shows them all, or a carousel that shows one at a time.
     The layout needs no script, so nothing to fail: the carousel is a list a visitor scrolls sideways,
     a focusable region because a keyboard has no other way to scroll it. Its buttons and count are
     `hidden` until `static/_image/carousel.js` runs, so without it there is no button that does
     nothing. Every image with an alt is a link to its larger file, which the lightbox opens with its
     arrows through this gallery. Nothing left to show: nothing; one image left: no carousel to walk.
     How an image stands on the carousel's stage is a class from its own size (`stageFit`), because a
     style attribute falls under the CSP. -->
<script lang="ts">
  import type { RenderBlock, RenderImage, RenderModel } from './model.js';
  import Credit from './Credit.svelte';
  import Picture from './Picture.svelte';
  import { isTall, sizesOf, stageFit } from './sizes.js';
  import { CAROUSEL_SCRIPT, LIGHTBOX_SCRIPT, largerImage, lightboxAttributes } from './lightbox.js';

  let {
    block,
    model,
    anchor,
    eager = false,
  }: {
    block: Extract<RenderBlock, { type: 'gallery' }>;
    model: RenderModel;
    anchor?: string;
    /** The first image of the page is this gallery's first. */
    eager?: boolean;
  } = $props();

  const { gallery } = $derived(sizesOf(model.layout));
  const carousel = $derived(block.variant === 'carousel');
  const tall = $derived(carousel && block.images.some(isTall));
  const walks = $derived(carousel && block.images.length > 1);
  const sizes = $derived((image: RenderImage) =>
    carousel ? gallery.carousel[block.width](image, tall) : gallery.grid[block.width]
  );
  const opens = $derived(block.images.some((image) => largerImage(image, 'gallery')));
  const words = $derived(model.copy.lightbox);
  const total = $derived(String(block.images.length));
</script>

<svelte:head>
  {#if opens}<script type="module" src={LIGHTBOX_SCRIPT}></script>{/if}
  {#if walks}<script type="module" src={CAROUSEL_SCRIPT}></script>{/if}
</svelte:head>

{#snippet items()}
  {#each block.images as image, i (i)}
    <li class={carousel ? `stage-${stageFit(image)}` : undefined}>
      <figure>
        <Picture
          {image}
          base={model.base}
          sizes={sizes(image)}
          eager={eager && i === 0}
          large={largerImage(image, 'gallery')}
          enlarge={words.enlarge}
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

{#snippet step(label: string, path: string)}
  <button type="button" class="carousel-button">
    <!-- Lucide (ISC), the lightbox's own arrows. -->
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"><path d={path} /></svg
    >
    <span class="carousel-word">{label}</span>
  </button>
{/snippet}

{#if block.images.length}
  <section
    id={anchor}
    class="block gallery gallery-{block.variant} width-{block.width}{tall ? ' stage-tall' : ''}"
    {...opens ? lightboxAttributes(words) : {}}
  >
    {#if walks}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex: a scrolling region must be reachable by keyboard (axe scrollable-region-focusable) -->
      <ul class="gallery-list" tabindex="0" aria-label={model.copy.galleryCarousel}>
        {@render items()}
      </ul>
      <div class="carousel-controls" hidden>
        {@render step(words.previous, 'm15 18-6-6 6-6')}
        <p class="carousel-count" aria-live="polite" data-count={words.count}>
          <span aria-hidden="true">1 / {total}</span><span class="carousel-word"
            >{words.count.replace('{n}', '1').replace('{total}', total)}</span
          >
        </p>
        {@render step(words.next, 'm9 18 6-6-6-6')}
      </div>
    {:else}
      <ul class="gallery-list">
        {@render items()}
      </ul>
    {/if}
  </section>
{/if}
