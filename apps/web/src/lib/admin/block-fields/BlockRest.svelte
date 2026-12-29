<!-- The shared closed card shows text, a picture, photos or a summary before editing. -->
<script lang="ts">
  import BlockRow from './BlockRow.svelte';
  import { BlockImage, BlockSummary, BlockText, PhotoStrip } from '../ui/index.js';
  import { rowShape } from '#lib/blocks/sizes.js';
  import { BLOCK_PRESENTATION } from '../block-presentation.js';
  import { layoutWords, restWords } from '../block-rest-words.js';
  import type { MediaChoice } from '../media-choice.js';
  import { thumbPath } from '../ui/thumb.js';
  import { creditText, creditWords } from '#lib/blocks/credit.js';
  import { Button } from '../ui/index.js';
  import { countFigures } from '#lib/campaign-count.js';
  import type { SiteContent } from '#lib/server/mail/edition-workspace.js';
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
    siteContent,
    canWrite = false,
    saveAction,
    repeated = false,
    wide = false,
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
    siteContent?: SiteContent;
    canWrite?: boolean;
    saveAction?: string;
    repeated?: boolean;
    /** The page is in the frame layout, where a row stands side by side. */
    wide?: boolean;
    media: readonly MediaChoice[];
  } = $props();
  const t = $derived(ui(locale));
</script>

{#snippet picture(img: NonNullable<typeof b.image>, field: string)}
  {@const prefix = `b.${b.id}.p.${b.type === 'image' ? '' : 'image.'}`}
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
    frame={b.type === 'row' && img.card
      ? { shape: rowShape(img.card), focal: img.focal }
      : undefined}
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
{#if siteContent}
  {#if siteContent.automatic}<p>{t('admin.newsletter.workspace.current')}</p>{/if}
  {#if siteContent.entries.length}
    <ul>
      {#each siteContent.entries as entry (entry.id)}
        <li>
          <span lang={work}>{entry.title}</span>
          {#if siteContent.previous?.includes(entry.id)}<span class="ui-hint">
              · {t('admin.newsletter.workspace.repeated')}</span
            >{/if}
          {#if entry.campaign?.counter}
            {@const numbers = countFigures(
              entry.campaign.counter,
              entry.campaign.counter.target,
              work
            )}
            <span> · {numbers.count} {t(`block.campaign.unit.${entry.campaign.kind}`)}</span>
            {#if numbers.target}<span>
                · {fill(t('block.campaign.goal'), { target: numbers.target })}</span
              >{/if}
          {/if}
        </li>
      {/each}
    </ul>
  {:else}<p>{t('admin.newsletter.workspace.emptyList')}</p>{/if}
  {#if siteContent.automatic && canWrite}
    <Button
      variant="link"
      formaction={saveAction}
      name={`b.${b.id}.p.fix`}
      value={siteContent.entries.map((entry) => entry.id).join(',')}
      >{t('admin.newsletter.workspace.fix')}</Button
    >
  {/if}
  {#if b.type === 'campaign-card' || siteContent.entries.some((entry) => entry.campaign)}
    <p class="ui-hint">{t('admin.newsletter.workspace.counter')}</p>
  {/if}
{:else if BLOCK_PRESENTATION[b.type].rest === 'image' && b.image}
  {@render picture(b.image, 'mediaId')}
{:else if BLOCK_PRESENTATION[b.type].rest === 'gallery'}
  {@const { display, tiles } = BLOCK_PRESENTATION[b.type]}
  {@const prefix = `b.${b.id}.p.`}
  <PhotoStrip
    list="{prefix}{tiles?.list}"
    {values}
    {media}
    {locale}
    {work}
    {base}
    layout={layoutWords(
      values,
      display.map((key) => `${prefix}${key}`),
      t
    )}
  />
{:else if BLOCK_PRESENTATION[b.type].rest === 'row' && b.text?.kind === 'row'}
  {#snippet boxed()}{#if b.image}{@render picture(b.image, 'image-mediaId')}{/if}{/snippet}
  <BlockRow view={b.text} picture={b.image ? boxed : undefined} {wide} {locale} />
{:else if BLOCK_PRESENTATION[b.type].rest === 'text' && b.text && b.text.kind !== 'row'}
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

{#if repeated}<p class="ui-hint">{t('admin.newsletter.workspace.repeatedStories')}</p>{/if}
