<!-- The narrow and the wide frame of one image, drawn with the public positioning rules. Shared by
     the crop fields and the page that shows a crop proposal, so a proposal looks the way it will
     once accepted. The shape follows `data-layout` on the `.image-placement` around it, which the
     fields' script changes while someone picks another header. -->
<script lang="ts">
  import type { ImagePlacement } from '@mycel/core';
  import { ui } from '../../../i18n/index.js';
  import { framingAttributes } from '../../blocks/framing.js';
  import type { MediaChoice } from '../media-choice.js';

  let {
    media,
    base,
    locale,
    placement,
  }: {
    media: MediaChoice;
    base: string;
    locale: string;
    placement: ImagePlacement | undefined;
  } = $props();

  const t = $derived(ui(locale));
  const focal = $derived(media.focal ?? { x: 0.5, y: 0.5 });
  const attributes = $derived(framingAttributes(placement, focal));
  const src = $derived(media.card ? `${base}/media/${media.id}/variant/${media.card.file}` : '');
</script>

<div class="placement-previews">
  {#each ['narrow', 'wide'] as const as size (size)}
    <figure data-frame-preview={size}>
      <figcaption>{t(`admin.placement.${size}`)}</figcaption>
      {#if media.card}
        <img
          {src}
          alt=""
          width={media.card.width}
          height={media.card.height}
          loading="lazy"
          class="fx-{Math.round(focal.x * 10)} fy-{Math.round(focal.y * 10)}"
          data-frame-fit={attributes['data-frame-fit']}
          data-frame-x={attributes['data-frame-x']}
          data-frame-y={attributes['data-frame-y']}
          data-frame-fit-narrow={attributes['data-frame-fit-narrow']}
          data-frame-x-narrow={attributes['data-frame-x-narrow']}
          data-frame-y-narrow={attributes['data-frame-y-narrow']}
          data-frame-fit-wide={attributes['data-frame-fit-wide']}
          data-frame-x-wide={attributes['data-frame-x-wide']}
          data-frame-y-wide={attributes['data-frame-y-wide']}
          draggable="false"
        />
      {/if}
    </figure>
  {/each}
</div>

<style>
  .placement-previews {
    display: grid;
    gap: 0.75rem;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 10rem), 1fr));
  }
  figure {
    margin: 0;
    min-width: 0;
  }
  img {
    display: block;
    width: 100%;
    height: auto;
    object-fit: var(--frame-fit, cover);
    background: var(--color-surface-bg);
  }
  :global(.image-placement:not([data-layout='standard'])) img {
    aspect-ratio: 3 / 2;
  }
  :global(.image-placement[data-layout='compact']) [data-frame-preview='narrow'] img {
    aspect-ratio: 16/9;
  }
  :global(.image-placement[data-layout='person']) [data-frame-preview='narrow'] img {
    aspect-ratio: 286 / 200;
  }
  :global(.image-placement[data-layout='person']) [data-frame-preview='wide'] img {
    aspect-ratio: 255 / 200;
  }
  :global(.image-placement[data-layout='cover']) [data-frame-preview='narrow'] img {
    aspect-ratio: 390 / 830;
    width: 48%;
    margin-inline: auto;
  }
  :global(.image-placement[data-layout='cover']) [data-frame-preview='wide'] img {
    aspect-ratio: 1440 / 830;
  }
  :global(.image-placement[data-layout='split']) img {
    aspect-ratio: 4 / 3;
  }
  :global(.image-placement[data-drag-ready]) img {
    touch-action: pan-y;
  }
  :global(.image-placement[data-drag-ready]) img:global([data-draggable]) {
    touch-action: none;
    cursor: grab;
  }
</style>
