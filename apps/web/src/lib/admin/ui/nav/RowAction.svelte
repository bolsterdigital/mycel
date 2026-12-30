<!-- One broad navigation target for a row's title and facts. Sibling actions stay outside it.
     The button form lets a native draft decision run before that same navigation. What else can be
     done with the row goes in `actions` and behaves as in a table (RowActions): in sight on hover
     and focus, always on a screen without hover. The link keeps the whole row; the actions lie over
     it on the line of the title, before the chevron, so the chevrons of a list stay in line. A row
     too narrow for both has them under the link, always in sight. An email address in the title
     may break after its @, and there first. Rejected: a menu there, one more
     step for the two actions that fit, and the actions after the chevron, which then stands halfway
     the row.
     `lead` stands before the title, inside the link: the mark of a step, which its facts repeat in
     words. In a row with no room for a long word beside it, it shares a first line with the chevron.
     A list in a card that has room around it already sets `--row-inline` and `--row-block`. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';
  import Button from '../display/Button.svelte';
  import RowActions from '../display/RowActions.svelte';
  import Icon from '../Icon.svelte';

  type Props = { title: string; children?: Snippet } & (
    { lead?: undefined; actions?: Snippet | undefined } | { lead: Snippet; actions?: undefined }
  ) &
    (
      | ({ href: string } & Omit<HTMLAnchorAttributes, 'title' | 'children'>)
      | ({ href?: undefined } & Omit<HTMLButtonAttributes, 'title' | 'children'>)
    );
  let { title, children, lead, actions, ...attributes }: Props = $props();
</script>

{#if actions}
  <div class="host">
    <div class="row-action with-actions">
      {@render link()}
      <RowActions>{@render actions()}</RowActions>
    </div>
  </div>
{:else if lead}
  <div class="host">
    <div class="row-action with-lead">{@render link()}</div>
  </div>
{:else}
  <div class="row-action">{@render link()}</div>
{/if}

{#snippet link()}
  <Button {...attributes} variant="link">
    {#if lead}<span class="lead">{@render lead()}</span>{/if}
    <span class="copy">
      <strong
        >{#each title.split(/(?<=@)/) as part, i}{#if i}<wbr />{/if}{part}{/each}</strong
      >
      {#if children}<span class="facts">{@render children()}</span>{/if}
    </span>
    <Icon name="chevron-right" />
  </Button>
{/snippet}

<style>
  .row-action > :global(.ui-button) {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: var(--space-2);
    inline-size: 100%;
    padding: var(--row-block, var(--space-2)) var(--row-inline, min(var(--space-2), 2vw));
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
  .row-action > :global(.ui-button > .ui-icon) {
    flex: none;
    margin-inline-start: auto;
  }
  /* On the line of the title, however many lines the facts take. */
  .lead {
    display: flex;
    flex: none;
    align-items: center;
    align-self: start;
    block-size: 1.25em;
  }
  /* A column of a grid would be as wide as its longest word, and an email address ran off the row. */
  .copy {
    display: flex;
    flex-direction: column;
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
  /* Not on a row in a table, whose column would lose the width of its content. */
  .host {
    container-type: inline-size;
  }
  @container (width < 14rem) {
    .with-lead > :global(.ui-button) {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: var(--space-0);
    }
    .with-lead .copy {
      grid-area: 2 / 1 / auto / -1;
    }
    .with-lead > :global(.ui-button > .ui-icon) {
      grid-area: 1 / 2;
    }
  }
  /* Under the text, whose own room at the bottom the height of an action already gives. */
  .with-actions > :global(.ui-button) {
    padding-block-end: var(--space-0);
  }
  /* The labels start where the title starts: an action has a padding of its own. */
  .with-actions > :global(.ui-row-actions) {
    justify-content: start;
    min-inline-size: 0;
    padding-inline: calc(min(var(--space-2), 2vw) - var(--space-0));
    opacity: 1;
  }
  .with-actions > :global(.ui-row-actions:has([open])) {
    padding-block-end: var(--space-2);
  }
  @container (width >= 30rem) {
    /* The title, the actions and the chevron share three columns and the first line, so the title
       keeps clear of the actions. The facts run on under them, or a long one would take a second
       line for actions that are out of sight. */
    .with-actions {
      display: grid;
      grid-template-columns: minmax(10rem, 1fr) auto auto;
      align-items: start;
      column-gap: var(--space-1);
    }
    .with-actions > :global(.ui-button) {
      grid-area: 1 / 1 / auto / -1;
      display: grid;
      grid-template-columns: subgrid;
      gap: var(--space-0) normal;
      align-content: start;
      block-size: 100%;
      padding-block-end: var(--space-2);
    }
    .with-actions .copy {
      display: contents;
    }
    .with-actions .facts {
      grid-area: 2 / 1 / auto / 3;
    }
    .with-actions > :global(.ui-button > .ui-icon) {
      grid-area: 1 / 3 / span 2;
    }
    .with-actions > :global(.ui-row-actions) {
      grid-area: 1 / 2;
      position: relative;
      z-index: 1;
      margin-block-start: calc(var(--space-2) + (1.25em - var(--tap)) / 2);
      padding-inline: 0;
    }
    /* A question opens under the actions, which stay under the pointer: it is wider than its own
       action and runs on to the left, in a column that makes room for it beside the facts. */
    .with-actions > :global(.ui-row-actions:has([open])) {
      --question: min(21rem, 55cqi);
      flex-wrap: nowrap;
      align-items: start;
      justify-content: end;
      min-inline-size: var(--question);
    }
    .with-actions:has(> :global(.ui-row-actions [open])) .facts {
      grid-column-end: 2;
    }
    .with-actions > :global(.ui-row-actions > .ui-confirm[open]) {
      flex-basis: auto;
    }
    .with-actions > :global(.ui-row-actions > .ui-confirm[open] > .ui-confirm-body) {
      inline-size: var(--question);
      margin-inline-start: calc(100% - var(--question));
    }
  }
  @container (width >= 30rem) {
    @media (hover: hover) {
      .with-actions:not(:hover) > :global(.ui-row-actions:not(:focus-within, :has([open]))) {
        opacity: 0;
      }
    }
  }
</style>
