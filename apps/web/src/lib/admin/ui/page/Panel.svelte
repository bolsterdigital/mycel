<!-- What stands in the panel of a `PanelPage`: a head with what is open and Close, the fields, and a
     foot with Save. Head and foot stay in sight while the fields scroll (panel.css); where the text
     is large or the window low they scroll along, or nothing would be left to read between them.
     The screen brings its own Close, since leaving may have to ask about what was typed. -->
<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    id,
    kind,
    title,
    close,
    head,
    foot,
    children,
  }: {
    id: string;
    /** What sort of thing is open, small above its name. */
    kind: string;
    title: string;
    close: Snippet;
    /** Under the title and in sight with it, such as the choice of a language. */
    head?: Snippet | undefined;
    foot: Snippet;
    children: Snippet;
  } = $props();
</script>

<section {id} class="ui-panel-body" aria-labelledby="{id}-title">
  <header>
    <div class="ui-panel-name">
      <p>{kind}</p>
      <h2 id="{id}-title">{title}</h2>
    </div>
    {@render close()}
    {#if head}<div class="ui-panel-extra">{@render head()}</div>{/if}
  </header>
  <div class="ui-panel-fields ui-fields">{@render children()}</div>
  <footer>{@render foot()}</footer>
</section>
