<!-- The people of a team: small portraits beside each other, or a row per person with the
     bio, or on a narrow page. Team members exist without profile pages. Only the resolved name link
     navigates, stretched over the portrait; contact links remain separate native controls, rather
     than nesting them in a clickable card. Who has no portrait shows their initials in the same
     square, and a team in which nobody has one shows none. An organisation shows its logo whole
     (contained, not cropped to a portrait) and links to its site. -->
<script lang="ts">
  import type { RenderBlock, RenderModel } from './model.js';
  import { headingTag } from './headings.js';
  import { initials } from './initials.js';
  import { withBase } from './rich-text.js';
  import Picture from './Picture.svelte';
  import { portraitSizes, sizesOf } from './sizes.js';
  let {
    block,
    model,
    eager = false,
    anchor,
    depth,
  }: {
    block: Extract<RenderBlock, { type: 'people-grid' }>;
    model: RenderModel;
    eager?: boolean;
    /** The element id a link to this block lands on (`anchor.ts`). */
    anchor?: string;
    /** The heading depth the block sits under (1: under the document title); its own title is one deeper. */
    depth: number;
  } = $props();
  const firstImageId = $derived(block.people.find((p) => p.image)?.id);
  const sizes = $derived(sizesOf(model.layout).people[block.showBio ? 'rows' : 'grid']);
</script>

{#if block.people.length}
  <div id={anchor} class="block width-wide people-grid{block.showBio ? ' people-rows' : ''}">
    <ul>
      {#each block.people as person (person.id)}
        {@const organisation = person.kind === 'organisation'}
        <li class="person-card{organisation ? ' person-card-organisation' : ''}">
          {#if firstImageId}
            <div class="person-photo">
              {#if person.image}
                <Picture
                  image={person.image}
                  framed={!organisation}
                  base={model.base}
                  sizes={organisation ? sizes : portraitSizes(sizes, person.image)}
                  eager={eager && person.id === firstImageId}
                />
              {:else}
                <span aria-hidden="true">{initials(person.name)}</span>
              {/if}
            </div>
          {/if}
          <div class="person-text">
            <svelte:element this={headingTag(depth + 1)}>
              {#if person.href}<a href={withBase(model.base, person.href)}>{person.name}</a
                >{:else}{person.name}{/if}
            </svelte:element>
            {#if block.showRole && person.role}<p class="person-role">{person.role}</p>{/if}
            {#if block.showBio && person.bio}<p class="person-bio">{person.bio}</p>{/if}
            {#if block.showContact && (person.publicEmail || person.phone || person.links.length)}
              <div class="person-contact">
                {#if person.publicEmail}<a href="mailto:{person.publicEmail}" rel="me"
                    >{person.publicEmail}</a
                  >{/if}
                {#if person.phone}<a href="tel:{person.phone}" rel="me">{person.phone}</a>{/if}
                {#each person.links as link}<a href={link.url} rel="me">{link.label}</a>{/each}
              </div>
            {/if}
          </div>
        </li>
      {/each}
    </ul>
  </div>
{/if}
