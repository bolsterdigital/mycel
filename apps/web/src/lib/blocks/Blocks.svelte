<!-- The block list of one render model: one component per type, nothing resolved here. `paywall`
     renders nothing (the teaser boundary of #19), and a block whose reference did not resolve
     (restricted or deleted image, unknown form) renders nothing either. `preview` is the admin
     preview's note for forms (#11), which then do not post; `campaignNotes` are the preview's words
     for a campaign card: that it is a live reference, or why it shows nothing (ADR 033 rule 4),
     and for a campaign's form that the public page does not show yet or any more, and for a podcast
     that is off. -->
<script lang="ts">
  import type { FormState, RenderBlock, RenderModel } from './model.js';
  import Self from './Blocks.svelte';
  import Callout from './Callout.svelte';
  import CampaignCard from './CampaignCard.svelte';
  import CampaignNotice from './CampaignNotice.svelte';
  import Cards from './Cards.svelte';
  import Overview from './Overview.svelte';
  import Stories from './Stories.svelte';
  import Podcast from './Podcast.svelte';
  import PeopleGrid from './PeopleGrid.svelte';
  import Cta from './Cta.svelte';
  import Faq from './Faq.svelte';
  import FileDownload from './FileDownload.svelte';
  import Audio from './Audio.svelte';
  import Form from './Form.svelte';
  import Gallery from './Gallery.svelte';
  import Heading from './Heading.svelte';
  import Timeline from './Timeline.svelte';
  import Hero from './Hero.svelte';
  import Image from './Image.svelte';
  import Quote from './Quote.svelte';
  import RichText from './RichText.svelte';
  import Row from './Row.svelte';
  import ManagedVideo from './ManagedVideo.svelte';
  import SocialConversation from './SocialConversation.svelte';
  import Chart from './Chart.svelte';
  import VideoEmbed from './VideoEmbed.svelte';
  import { anchorIds } from './anchor.js';

  let {
    model,
    formState = null,
    preview = null,
    selectable = false,
    eagerFirstImage = true,
    campaignNotes = null,
    depth = 1,
    readingSupport = false,
  }: {
    model: RenderModel;
    formState?: FormState | null;
    preview?: string | null;
    campaignNotes?: {
      live: string;
      reasons: Record<string, string>;
      form: Record<string, string>;
      podcast: string;
    } | null;
    selectable?: boolean;
    /** Public article body: the remainder can be tucked away behind an editorial CTA. */
    readingSupport?: boolean;
    /** False when the page shows a hero image above the blocks, which is then the eager one. */
    eagerFirstImage?: boolean;
    /**
     * The heading depth the blocks sit under: 1 directly under the document title, deeper when a
     * container with its own title nests them (ADR 038 rule 3). Every block reads its levels from it.
     */
    depth?: number;
  } = $props();

  // The first image of the page loads eagerly: it is likely above the fold.
  const firstImage = $derived(
    eagerFirstImage
      ? model.blocks.find(
          (b) =>
            b.id !== model.lifted &&
            (((b.type === 'image' || b.type === 'hero' || b.type === 'row') && b.image) ||
              ((b.type === 'video-embed' || b.type === 'video') && b.poster) ||
              (b.type === 'gallery' && b.images.length) ||
              (b.type === 'podcast' && b.podcast?.cover) ||
              (b.type === 'people-grid' && b.people.some((p) => p.image)) ||
              ((b.type === 'overview' || b.type === 'stories') && b.entries.some((e) => e.image)))
        )?.id
      : undefined
  );
  // Each block's element id, which a menu link's anchor lands on (`anchor.ts`).
  const anchors = $derived(anchorIds(model.blocks));
</script>

{#snippet rendered(block: RenderBlock)}
  {#if block.type === 'heading'}
    <Heading anchor={anchors.get(block.id)} {depth} text={block.text} />
  {:else if block.type === 'rich-text'}
    <RichText
      anchor={anchors.get(block.id)}
      doc={block.doc}
      {model}
      {depth}
      idPrefix={block.id}
      class={block.sourceId ? 'block rich-text rich-text-opening' : 'block rich-text'}
    />
  {:else if block.type === 'image'}
    {#if block.image}
      <Image
        anchor={anchors.get(block.id)}
        image={block.image}
        layout={block.layout}
        {model}
        eager={block.id === firstImage}
      />
    {/if}
  {:else if block.type === 'hero'}
    <Hero anchor={anchors.get(block.id)} {depth} {block} {model} />
  {:else if block.type === 'cta'}
    <Cta anchor={anchors.get(block.id)} {depth} {block} {model} {readingSupport} />
  {:else if block.type === 'people-grid'}
    <PeopleGrid
      anchor={anchors.get(block.id)}
      {depth}
      {block}
      {model}
      eager={block.id === firstImage}
    />
  {:else if block.type === 'overview'}
    <Overview
      anchor={anchors.get(block.id)}
      {depth}
      {block}
      {model}
      eager={block.id === firstImage}
    />
  {:else if block.type === 'stories'}
    <Stories
      anchor={anchors.get(block.id)}
      {depth}
      {block}
      {model}
      eager={block.id === firstImage}
    />
  {:else if block.type === 'podcast'}
    {#if campaignNotes && block.diagnosis}
      <p class="block preview-note preview-note-warning">{campaignNotes.podcast}</p>
    {/if}
    <Podcast
      anchor={anchors.get(block.id)}
      {depth}
      {block}
      {model}
      eager={block.id === firstImage}
    />
  {:else if block.type === 'cards'}
    <Cards anchor={anchors.get(block.id)} {depth} {block} {model} />
  {:else if block.type === 'file-download'}
    <FileDownload anchor={anchors.get(block.id)} {depth} {block} {model} />
  {:else if block.type === 'gallery'}
    <Gallery anchor={anchors.get(block.id)} {block} {model} eager={block.id === firstImage} />
  {:else if block.type === 'audio'}
    <Audio anchor={anchors.get(block.id)} {depth} {block} {model} />
  {:else if block.type === 'timeline'}
    <Timeline anchor={anchors.get(block.id)} {depth} {block} {model} />
  {:else if block.type === 'callout'}
    <Callout anchor={anchors.get(block.id)} {depth} {block} {model} />
  {:else if block.type === 'row'}
    <Row anchor={anchors.get(block.id)} {depth} {block} {model} eager={block.id === firstImage} />
  {:else if block.type === 'faq'}
    <Faq anchor={anchors.get(block.id)} {depth} {block} {model} />
  {:else if block.type === 'quote'}
    <Quote anchor={anchors.get(block.id)} {block} />
  {:else if block.type === 'video'}
    <ManagedVideo {block} {model} anchor={anchors.get(block.id)} eager={block.id === firstImage} />
  {:else if block.type === 'chart'}
    <Chart anchor={anchors.get(block.id)} {block} />
  {:else if block.type === 'social-conversation'}
    <SocialConversation anchor={anchors.get(block.id)} {block} {model} {depth} />
  {:else if block.type === 'video-embed'}
    <VideoEmbed anchor={anchors.get(block.id)} {block} {model} eager={block.id === firstImage} />
  {:else if block.type === 'form'}
    {#if campaignNotes && block.diagnosis}
      <p class="block preview-note preview-note-warning">{campaignNotes.form[block.diagnosis]}</p>
    {/if}
    {#if block.form}
      <Form
        anchor={anchors.get(block.id)}
        form={block.form}
        variant={block.variant}
        width={block.width}
        {model}
        state={formState}
        {preview}
        intro={block.intro}
        title={block.title}
        body={block.body}
        {depth}
      />
    {:else if block.campaign}
      <CampaignNotice
        anchor={anchors.get(block.id)}
        campaign={block.campaign}
        {model}
        id={block.id}
        variant={block.variant}
        width={block.width}
      />
    {:else if block.registrationClosed}
      <p id={anchors.get(block.id)} class="block">{model.copy.registrationOver}</p>
    {/if}
  {:else if block.type === 'campaign-card'}
    {#if campaignNotes}
      <p class="block preview-note" class:preview-note-warning={!block.campaign}>
        {block.campaign ? campaignNotes.live : campaignNotes.reasons[block.diagnosis ?? 'unknown']}
      </p>
    {/if}
    <CampaignCard
      anchor={anchors.get(block.id)}
      {depth}
      {block}
      {model}
      state={formState}
      {preview}
    >
      {#snippet body(blocks: RenderBlock[])}
        <!-- The campaign's text, one level under the card title (ADR 038 rule 3). -->
        <Self model={{ ...model, blocks }} depth={depth + 1} eagerFirstImage={false} />
      {/snippet}
    </CampaignCard>
  {/if}
{/snippet}

{#each model.blocks as block, index (block.id)}
  {#if block.id === model.lifted}
    <!-- The document header renders this recording (`recording.ts`). -->
  {:else if selectable}
    <div
      data-block-id={(block.type === 'rich-text' && block.sourceId) || block.id}
      class="preview-selectable"
    >
      {@render rendered(block)}
    </div>
  {:else}
    {@const next = model.blocks[index + 1]}
    {#if readingSupport && block.type === 'cta' && block.continueReading && next?.type === 'rich-text'}
      <RichText
        doc={{ type: 'doc', content: next.doc.content.slice(0, 3) }}
        {model}
        {depth}
        idPrefix={`reading-preview:${next.id}`}
        class="block reading-preview"
        inert
      />
    {/if}
    {@render rendered(block)}
  {/if}
{/each}
{#if readingSupport}<div class="reading-end"></div>{/if}
