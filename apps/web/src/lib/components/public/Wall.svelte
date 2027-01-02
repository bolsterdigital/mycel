<!-- The card with which a site asks a reader to sign up or pay (ADR 050): the message on an open
     article (`PaywallMessage.svelte`) and the wall on a closed one (`ReaderGate.svelte`) are this
     one card, so they look like one thing. A line on top for who is a member already, or the way
     out of a message one can close, the site's logo, one title, one sentence, one button or the signup form, and under a line what else there
     is. Every offer is a link of its own with words; only the button is a button, so nothing has to
     fit in a row. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { ClassValue } from 'svelte/elements';
  import type { WallCard } from '#lib/server/public/paywall/message.js';

  let {
    card,
    id,
    class: names,
    top,
    action,
  }: {
    card: WallCard;
    /** The id of the heading that names the section. */
    id: string;
    class?: ClassValue;
    top?: Snippet;
    /** In place of the button. */
    action?: Snippet;
  } = $props();

  // A mark fills a circle; a wordmark would lose its ends in one.
  const mark = $derived(card.logo && Math.abs(card.logo.width / card.logo.height - 1) < 0.25);
</script>

<section class={['wall', names]} aria-labelledby={id}>
  {#if card.strip}
    <p class="wall-strip">
      <span>{card.strip.lead}</span>
      <a href={card.strip.href} rel="nofollow">{card.strip.label}</a>
    </p>
  {/if}
  <div class="wall-in">
    {@render top?.()}
    {#if card.logo}
      <img
        class={['wall-logo', mark && 'wall-mark']}
        src={card.logo.src}
        alt=""
        width={card.logo.width}
        height={card.logo.height}
        loading="lazy"
      />
    {/if}
    <h2 {id}>{card.title}</h2>
    <p class="wall-text">{card.body}</p>
    {#if action}
      {@render action()}
    {:else if card.primary}
      <p class="wall-go"><a class="button" href={card.primary.href}>{card.primary.label}</a></p>
    {/if}
    {#if card.others.length}
      <ul class="wall-others">
        {#each card.others as other (other.href)}
          <li>
            {#if other.lead}<span>{other.lead}</span>{/if}
            <a href={other.href}>{other.label}</a>
          </li>
        {/each}
      </ul>
    {/if}
  </div>
</section>
