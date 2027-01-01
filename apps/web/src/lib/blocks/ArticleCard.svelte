<!-- The title is the single stretched link. Both archives and author profiles use this surface,
     including its decorative image, excerpt, and focus ring. The caller owns the grid and heading.
     An article's section stands above the title as a small heading, a short excerpt under it, and
     the card closes with one line of facts (date or the caller's own, a recording's mark and
     length, an event's place, "for members"), each a span the stylesheet separates with a dot.
     A card with a footer keeps the facts under the title. Rejected: the date between title and
     excerpt, which parted two texts that read as one (none of twelve news sites measured in
     2027-01 does it), and a paragraph per fact, which made a card with three facts
     three lines taller than its neighbours, and the summary at body size, larger than the title
     on a site whose heading font runs small.
     A caller with its own excerpt (the search page's fragment, MY-308) passes `fragment` in place
     of `summary`: text segments, the matching ones marked with <mark>, in the same paragraph. A link in `footer` (a search
     result's moments) lies above the stretched title link, overview.css. -->
<script module lang="ts">
  const excerptLimit = 120;
  const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  /** A sentence end inside the room: `!`, `?`, or a full stop after a word of five letters or
   *  more, so "Dr.", "o.a." and "bijv." never end an excerpt. */
  const sentenceEnd = /(?:[!?]|(?<![\p{L}\p{N}.])[\p{L}\p{N}]{5,}\.)(?= )/gu;

  /**
   * The card's excerpt, in its HTML so the text wraps naturally at larger sizes: the summary when
   * it fits, else its whole sentences when they fill at least half the room, else its words up to
   * the limit and an ellipsis. The full summary still belongs to the item and the shared overview
   * read model. Rejected: clamping lines in CSS, which hides text a reader at 200% cannot reach,
   * and always cutting at the limit, which ends a card on "En…".
   */
  export function cardExcerpt(summary: string): string {
    const flat = summary.replace(/\s+/g, ' ').trim();
    if (flat.length <= excerptLimit) return flat;
    const letters = Array.from(graphemes.segment(flat), ({ segment }) => segment);
    if (letters.length <= excerptLimit) return flat;
    // One letter past the limit, so a sentence that ends exactly on it is seen.
    const room = letters.slice(0, excerptLimit + 1).join('');
    let whole = 0;
    for (const match of room.matchAll(sentenceEnd)) whole = match.index + match[0].length;
    if (whole >= excerptLimit / 2) return room.slice(0, whole);
    const head = letters.slice(0, excerptLimit - 1).join('');
    const lastSpace = head.lastIndexOf(' ');
    const excerpt =
      letters[excerptLimit - 1] === ' ' || lastSpace < 0 ? head : head.slice(0, lastSpace);
    return `${excerpt.replace(/[.,;:…]+$/, '')}…`;
  }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HeadingTag } from './headings.js';
  import type {
    RenderImage,
    RenderCardRecording,
    CardPlaceholder as Placeholder,
  } from './model.js';
  import Picture from './Picture.svelte';
  import CardPlaceholder from './CardPlaceholder.svelte';
  import Credit from './Credit.svelte';
  import type { BlockCopy } from './model.js';
  let {
    title,
    href,
    base,
    image,
    sizes,
    placeholder,
    heading,
    date,
    summary,
    section,
    place,
    restrictedLabel,
    recording,
    eager = false,
    metadata,
    fragment,
    footer,
    leadStory,
  }: {
    title: string;
    href: string;
    base: string;
    image: RenderImage | null;
    sizes: string;
    placeholder?: Placeholder | undefined;
    heading: HeadingTag;
    /** Absent on a piece without one (a newsletter's piece elsewhere): no date line. */
    date?: { iso: string; label: string } | undefined;
    summary: string | null;
    /** An article's first section, the small heading above the title. Absent on a list whose own
     *  title says it (a section's page). */
    section?: string | null | undefined;
    place?: string | null;
    restrictedLabel?: string | null;
    recording?: RenderCardRecording | null;
    eager?: boolean;
    metadata?: Snippet;
    fragment?: readonly { text: string; match: boolean }[] | undefined;
    footer?: Snippet;
    leadStory?: { section: string | null; creditWords: BlockCopy['credit'] } | undefined;
  } = $props();

  // A search result, a campaign with its count and the lead of an opening keep the facts under the
  // title: there they say what the text below them is. A card's own facts close it.
  const factsUnderTitle = $derived(!!leadStory || !!footer);
</script>

{#snippet facts()}
  {#if leadStory ? leadStory.section || restrictedLabel : date || metadata || recording || place || restrictedLabel}
    <p class="overview-meta" class:overview-closing={!factsUnderTitle}>
      {#if leadStory}
        {#if leadStory.section}<span>{leadStory.section}</span>{/if}
      {:else if metadata}
        {@render metadata()}
      {:else if date}
        <time class="overview-date" datetime={date.iso}>{date.label}</time>
      {/if}
      {#if recording}
        <!-- A Video/audio article (MY-304): the play mark is decoration, the word beside it says it. -->
        <span class="overview-recording">
          <svg class="overview-play" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
            <path d="M4 2.5v11l9-5.5z" />
          </svg>
          {recording.label}{#if recording.duration}{' · '}<time datetime={recording.duration.iso}
              >{recording.duration.label}</time
            >{/if}
        </span>
      {/if}
      {#if place}<span class="overview-place">{place}</span>{/if}
      {#if restrictedLabel}<span class="overview-access">{restrictedLabel}</span>{/if}
    </p>
  {/if}
{/snippet}

<article class="campaign-card-inner overview-card" class:lead-story={leadStory}>
  {#if image}
    <div class="campaign-card-image">
      <Picture {image} {base} {sizes} framed {eager} />
      {#if leadStory && image.credit}
        <Credit credit={image.credit} words={leadStory.creditWords} linked={false} />
      {/if}
    </div>
  {:else if placeholder}
    <CardPlaceholder {placeholder} />
  {/if}
  <div class="campaign-card-text">
    {#if section}<p class="overview-kicker">{section}</p>{/if}
    <svelte:element this={heading} class="overview-card-title">
      <a {href}>{title}</a>
    </svelte:element>
    {#if factsUnderTitle}{@render facts()}{/if}
    {#if fragment?.length}<p class="overview-excerpt">
        {#each fragment as segment, i (i)}{#if segment.match}<mark>{segment.text}</mark
            >{:else}{segment.text}{/if}{/each}
      </p>
    {:else if summary}<p class="overview-excerpt">
        {leadStory ? summary : cardExcerpt(summary)}
      </p>{/if}
    {#if !factsUnderTitle}{@render facts()}{/if}
    {@render footer?.()}
  </div>
</article>
