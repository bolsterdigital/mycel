<!-- From the admin to the site itself: one look and one behaviour wherever a screen offers it. It
     opens beside the admin, so unsaved work stays where it is, and says so to a screen reader
     through the screen's own `#new-tab` line. Without an address there is no link: a page that is
     not live has nothing to show. -->
<script lang="ts">
  import Button from '../display/Button.svelte';
  import Icon from '../Icon.svelte';
  import { ui } from '../../../../i18n/index.js';

  let {
    href,
    locale,
    front = false,
  }: {
    href: string | null | undefined;
    locale: string;
    /** The site as a whole instead of the thing on this screen. */
    front?: boolean;
  } = $props();
  const t = $derived(ui(locale));
</script>

{#if href}
  <Button variant="link" {href} aria-describedby="new-tab" target="_blank"
    ><Icon name="external-link" />{t(
      front ? 'admin.shell.viewSite' : 'admin.content.action.view'
    )}</Button
  >
{/if}
