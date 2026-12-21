<!-- The shared closed card shows text, a picture or a summary before editing. -->
<script lang="ts">
  import { BlockImage, BlockSummary, BlockText } from '../ui/index.js';
  import { BLOCK_PRESENTATION } from '../block-presentation.js';
  import { restWords } from '../block-rest-words.js';
  import { thumbPath } from '../ui/thumb.js';
  import { creditText, creditWords } from '#lib/blocks/credit.js';
  import { fill, ui } from '../../../i18n/index.js';
  import type { previewOf, imageRestOf } from '#lib/server/content/content-blocks.js';
  import type { TextRest } from '#lib/server/content/content-blocks.js';
  import type { BlockType } from '@mycel/core';
  let {
    b,
    values,
    work,
    locale,
    base,
    restricted,
    heroId,
    media,
  }: {
    b: {
      id: string;
      type: BlockType;
      image: ReturnType<typeof imageRestOf>;
      text: TextRest | null;
      preview: ReturnType<typeof previewOf>;
    };
    values: Record<string, string>;
    work: string;
    locale: string;
    base: string;
    restricted: boolean;
    heroId?: string;
    media: readonly { id: string; thumb: boolean }[];
  } = $props();
  const t = $derived(ui(locale));
</script>

{#snippet picture(img: NonNullable<typeof b.image>, field: string)}
  {@const prefix = `b.${b.id}.p.${b.type === 'hero' ? 'image.' : ''}`}
  <BlockImage
    src={img.card ? `${base}/media/${img.mediaId}/variant/${img.card.file}` : null}
    width={img.card?.width ?? 4}
    height={img.card?.height ?? 3}
    caption={img.caption}
    captionSource={img.captionSource}
    credit={img.credit ? creditText(img.credit, creditWords(ui(work))) : null}
    missing={fill(t('admin.block.image.missing'), { file: img.label })}
    replace={{ href: `#b-${b.id}-p-${field}`, label: t('admin.block.image.replace') }}
    thumbSrc={thumbPath(base, img.mediaId)}
    previewLabel={t('admin.block.image.preview')}
    alt={{
      text: values[`${prefix}alt.${work}`] ?? '',
      decorative: values[`${prefix}decorative`] === 'on',
      from: `${prefix}alt.${work}`,
      decorativeFrom: `${prefix}decorative`,
      label: t('admin.block.field.alt'),
      decorativeLabel: t('admin.block.image.decorative'),
      missingLabel: t('admin.block.image.altMissing'),
    }}
  />
{/snippet}
{#if BLOCK_PRESENTATION[b.type].rest === 'image' && b.image}
  {@render picture(b.image, 'mediaId')}
{:else if BLOCK_PRESENTATION[b.type].rest === 'text' && b.text}
  {#if b.type === 'hero' && b.image}{@render picture(b.image, 'image-mediaId')}{/if}
  {@const words = restWords(b.text, restricted, t, locale)}
  <BlockText view={b.text} {...words} />
  {#if b.type === 'hero'}
    <p class="ui-hint">
      {t('admin.block.hero.legacy')}
      {#if heroId === b.id}
        <a href="#hero-conversion">{t('admin.block.hero.move')}</a>
      {/if}
    </p>
  {/if}
{:else}
  {@const image = b.preview.mediaId
    ? media.find((m) => m.id === b.preview.mediaId && m.thumb)
    : undefined}
  <BlockSummary
    text={b.preview.text}
    thumb={image ? thumbPath(base, image.id) : null}
    entries={b.preview.entries}
    empty={t('admin.block.emptySummary')}
  />
{/if}
