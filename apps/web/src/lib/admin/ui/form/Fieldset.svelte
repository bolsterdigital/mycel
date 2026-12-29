<!-- A group of fields under one legend, for what a visitor sees as one part of the page (skill
     cms-inrichting rule 2). `collapsed` folds it into a native <details> for settings that rarely
     change (rule 4); the legend stays the group's accessible name either way. With `current`, the
     line under the legend that says how things stand, the fold is a surface with a chevron, so
     nobody opens it only to look.
     No outline of its own: the card, section or dialog around it has one, and two inside each
     other read as "too many lines". Its legend is a subheading, with a hairline between one group
     and the next (form.css); a Fieldset inside a Fieldset (class `nested`) goes without the
     hairline. In a fold the summary says the same words, so there the legend is for a screen
     reader only. Rejected: refusing to render a nested Fieldset, which would take down every block
     form that nests (BlockFields). -->
<script lang="ts" module>
  /** The context key a Fieldset sets for what renders inside it. */
  export const GROUP = 'ui-group';
</script>

<script lang="ts">
  import { getContext, setContext, type Snippet } from 'svelte';
  import Icon from '../Icon.svelte';

  let {
    legend,
    hint,
    collapsed,
    current,
    children,
  }: {
    legend: string;
    hint?: string | undefined;
    /** Undefined: always open. false/true: foldable, starting open or closed. */
    collapsed?: boolean | undefined;
    /** What holds now, in one line under the legend of a fold; it follows what is filled in. */
    current?: string | undefined;
    children: Snippet;
  } = $props();

  const nested = getContext(GROUP) === true;
  setContext(GROUP, true);
</script>

{#snippet group()}
  <fieldset class={['ui-fieldset', 'ui-group', nested && 'nested']}>
    <legend class={[collapsed !== undefined && 'ui-visually-hidden']}>{legend}</legend>
    {#if hint}<p class="ui-hint">{hint}</p>{/if}
    <div class="ui-fields">{@render children()}</div>
  </fieldset>
{/snippet}

{#if collapsed === undefined}
  {@render group()}
{:else}
  <details class={['ui-fold', current && 'stated']} open={!collapsed}>
    <summary
      >{#if current}<Icon name="chevron-down" /><span>{legend}</span><span class="ui-fold-current"
          >{current}</span
        >{:else}{legend}{/if}</summary
    >
    {@render group()}
  </details>
{/if}
