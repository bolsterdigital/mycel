<!-- A page that says one thing after something a visitor did: a form that was sent, a link from a
     mail that was opened. Title, a few lines, an action where there is one, and the ways on.
     All of it starts at one edge: the title of an item is centred over its own text (base.css),
     but here the lines are the message, and a centred title over them read as two columns.
     Rejected: an ordinary page of the site for it, which every site would have to write and
     publish before its first signup. -->
<script lang="ts">
  import type { Snippet } from 'svelte';

  let {
    title,
    lines,
    links = [],
    children,
  }: {
    title: string;
    lines: readonly string[];
    links?: readonly { href: string; label: string }[];
    children?: Snippet;
  } = $props();
</script>

<main class="page moment">
  <h1>{title}</h1>
  {#each lines.filter(Boolean) as line, i (i)}<p>{line}</p>{/each}
  {@render children?.()}
  {#if links.length}
    <ul>
      {#each links as link (link.href)}<li><a href={link.href}>{link.label}</a></li>{/each}
    </ul>
  {/if}
</main>

<style>
  .moment > h1 {
    width: min(var(--content-width), 100% - 2 * var(--gutter));
    text-align: start;
  }
  /* An editor's thank-you text keeps its line breaks. */
  p {
    white-space: pre-line;
  }
  ul {
    padding: 0;
    list-style: none;
  }
  li a {
    display: inline-flex;
    align-items: center;
    min-block-size: var(--tap);
  }
</style>
