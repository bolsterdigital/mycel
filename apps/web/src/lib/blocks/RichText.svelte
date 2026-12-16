<!-- Rich text as escaped HTML from rich-text.ts (one walk for headings, links and footnotes). -->
<script lang="ts">
  import type { RichTextDoc } from '@mycel/core';
  import type { RenderModel } from './model.js';
  import { richTextHtml } from './rich-text.js';

  let {
    doc,
    model,
    depth,
    idPrefix,
    class: className = 'block rich-text',
    anchor,
    inert = false,
  }: {
    doc: RichTextDoc;
    model: RenderModel;
    /** The heading depth the text sits under (1: straight under the document title). */
    depth: number;
    idPrefix: string;
    class?: string;
    /** A visual excerpt; the regular prose is the accessible copy. */
    inert?: boolean;
    /** The element id a link to this block lands on (`anchor.ts`). */
    anchor?: string;
  } = $props();

  const html = $derived(
    richTextHtml(doc, {
      depth,
      links: model.links,
      base: model.base,
      idPrefix,
      footnotes: model.copy.footnotes,
      footnoteBack: model.copy.footnoteBack,
    })
  );
</script>

<div id={anchor} class={className} aria-hidden={inert || undefined} {inert}>{@html html}</div>
