<!-- Where the body of a restricted item was left out (ADR 016 rule 3): what the rest is for and,
     for a visitor, the way to sign in; with a tier that sells a membership, first the way to
     become a member (MY-254 PR 4). The body is not on the page at all: the core cut it before the
     page was built, so this is a notice, not a cover. The dark band it stands in darkens the last
     readable lines only once the reader has scrolled past them (paywall.css), with no script.
     `reader-gate` is the element the article's structured data names as the part that is not free. -->
<script lang="ts">
  import type { PublicGate } from '#lib/server/public/paywall/gate.js';
  import Wall from './Wall.svelte';

  let { gate }: { gate: PublicGate } = $props();
</script>

<div class="wall-band width-full" data-dark>
  <Wall card={gate} id="reader-gate-title" class="reader-gate" />
</div>
