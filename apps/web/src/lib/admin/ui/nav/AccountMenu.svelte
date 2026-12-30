<!-- The operator's own menu in the sidebar: who is signed in, the profile, the other sites and
     signing out. Part of the navigation (theme/admin.css, `.admin-account`), not a Fold: collapsed to
     a rail the sidebar shows only the avatar. -->
<script lang="ts">
  import type { ComponentProps, Snippet } from 'svelte';
  import Icon from '../Icon.svelte';
  import OperatorAvatar from '../OperatorAvatar.svelte';

  let {
    account,
    label,
    open,
    children,
  }: {
    account: ComponentProps<typeof OperatorAvatar>;
    label: string;
    open: boolean;
    children: Snippet;
  } = $props();
</script>

<details class="admin-account" {open}>
  <summary data-nav-expand
    ><OperatorAvatar {...account} /><span>{label}</span><Icon name="chevron-down" /></summary
  >
  <div class="admin-account-actions">{@render children()}</div>
</details>
