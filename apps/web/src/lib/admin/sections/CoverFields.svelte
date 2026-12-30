<!-- The cover of a section or a podcast: the library's picker and, once there is an image, what stays
     in view when it is cropped. Rejected: the crop before a choice, which has nothing to show. -->
<script lang="ts">
  import type { ImagePlacement } from '@mycel/core';
  import type { ComponentProps } from 'svelte';
  import ImagePlacementFields from '#lib/admin/header-fields/ImagePlacementFields.svelte';
  import { placementValues } from '#lib/admin/header-fields/placement-fields.js';
  import AdminScript from '#lib/admin/trusted/AdminScript.svelte';
  import { MediaPicker } from '#lib/admin/ui/index.js';

  let {
    id,
    label,
    hint,
    media,
    upload,
    stored,
    value,
    posted,
    base,
    locale,
  }: {
    id: string;
    label: string;
    hint?: string;
    media: ComponentProps<typeof MediaPicker>['options'];
    upload: boolean;
    stored: { imageId?: string | undefined; imagePlacement?: ImagePlacement | undefined } | null;
    /** What a refused save posted for a field, else what is stored. */
    value: (key: string, stored?: string) => string;
    /** All of a refused save: a crop it left out is left out, not as stored. */
    posted: Record<string, string> | undefined;
    base: string;
    locale: string;
  } = $props();
  const imageId = $derived(value('imageId', stored?.imageId));
  const cover = $derived(media.find((asset) => asset.id === imageId));
  const placement = $derived(placementValues('imagePlacement', stored?.imagePlacement));
  const read = (key: string) => (posted ? (posted[key] ?? '') : (placement[key] ?? ''));
</script>

<MediaPicker
  {id}
  name="imageId"
  {label}
  {hint}
  {locale}
  {base}
  options={media}
  {upload}
  value={imageId}
/>
{#if cover}
  <ImagePlacementFields
    name="imagePlacement"
    picker="imageId"
    media={cover}
    {base}
    {locale}
    layout="cover"
    {read}
  />
  <AdminScript src="/_admin/image-placement.js" />
{/if}
