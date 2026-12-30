<!-- The insert point between two cards of the edit screen: a light "+ Insert a block" that opens
     the choice of a type in place. Not a Fold: it adds something here, so it has a plus and no
     state, and closed it stays as quiet as the space between two blocks. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from '../Icon.svelte';

  let { id, label, children }: { id: string; label: string; children?: Snippet | undefined } =
    $props();
</script>

<details class="ui-block-insert" {id}>
  <summary><Icon name="plus" />{label}</summary>
  <!-- A link's target: a fragment opens the details around it, not the details it names. -->
  <div class="ui-block-insert-body" id="{id}-body">{@render children?.()}</div>
</details>
