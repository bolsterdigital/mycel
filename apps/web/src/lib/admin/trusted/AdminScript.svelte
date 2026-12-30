<!-- A progressive-enhancement script of the admin. A server-rendered page runs the tag, also without
     a client bundle. But a hydrated page can mount a component later (the writer's image card), and
     Svelte then copies a script from its template with `setAttribute('src')`, which Trusted Types
     refuse (vite.config.ts). So the tag is text that Svelte never copies, and a later mount imports
     the same address. The browser runs a module once; a `classic` script must guard itself against
     the second run. In the head a `blocking` one runs before the page is shown, for what decides
     where it stands.
     The import names the absolute URL: Vite's dev server rewrites a dynamic import of a path to
     `path?import`, a second module next to the tag's, so every script ran twice and a media
     picker got two search fields and two dropzones (production was unaffected).
     Rejected: a Trusted Types policy for script URLs, one more thing that can turn a string into
     code, for a path that needs none. -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { renderedHtml } from './rendered-html.js';

  let {
    src,
    classic = false,
    blocking = false,
  }: {
    src: `/_admin/${string}.js` | `/admin/${string}.js`;
    classic?: boolean;
    blocking?: boolean;
  } = $props();
  const kind = $derived((classic ? '' : ' type="module"') + (blocking ? ' blocking="render"' : ''));

  onMount(() => {
    void import(/* @vite-ignore */ new URL(src, document.baseURI).href);
  });
</script>

{@html renderedHtml(`<script${kind} src="${src}"></` + `script>`)}
