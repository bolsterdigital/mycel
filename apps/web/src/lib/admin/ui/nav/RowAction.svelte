<!-- One broad navigation target for a row's title and facts. Sibling actions stay outside it.
     The button form lets a native draft decision run before that same navigation. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';
  import Button from '../display/Button.svelte';
  import Icon from '../Icon.svelte';

  type Props = { title: string; children?: Snippet } & (
    | ({ href: string } & Omit<HTMLAnchorAttributes, 'title' | 'children'>)
    | ({ href?: undefined } & Omit<HTMLButtonAttributes, 'title' | 'children'>)
  );
  let { title, children, ...attributes }: Props = $props();
</script>

<div class="row-action">
  <Button {...attributes} variant="link">{@render content()}</Button>
</div>

{#snippet content()}
  <span class="copy">
    <strong>{title}</strong>
    {#if children}<span class="facts">{@render children()}</span>{/if}
  </span>
  <Icon name="chevron-right" />
{/snippet}

<style>
  .row-action > :global(.ui-button) {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: var(--space-2);
    inline-size: 100%;
    padding: var(--space-2) min(var(--space-2), 2vw);
    min-block-size: var(--tap);
    text-decoration: none;
  }
  .row-action > :global(.ui-button:is(:hover, :active)) {
    background: var(--color-muted-bg);
  }
  .row-action > :global(.ui-button:active) {
    box-shadow: inset 0 0 0 var(--control-border-width) currentColor;
  }
  .row-action > :global(.ui-button:focus-visible) {
    outline-offset: -2px;
  }
  .row-action :global(.ui-icon) {
    flex: none;
    margin-inline-start: auto;
  }
  .copy {
    display: grid;
    gap: var(--space-0);
    /* Give the longest word room before reserving space for the chevron. */
    flex: 1 1 min-content;
    min-inline-size: 0;
    max-inline-size: 100%;
    overflow-wrap: break-word;
  }
  .facts {
    color: var(--color-muted-fg);
    font-weight: normal;
  }
</style>
