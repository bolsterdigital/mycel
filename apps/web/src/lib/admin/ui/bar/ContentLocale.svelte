<!-- The language that lists and editors follow, on a site with more than one: a form that stores the
     choice and comes back to this screen. An edit screen has a switch of its own in the same place,
     which saves what was typed first. -->
<script lang="ts">
  import LocaleSwitch from '../nav/LocaleSwitch.svelte';
  import { getShell } from './shell.js';
  import { ui } from '../../../../i18n/index.js';

  let {
    words = false,
  }: {
    /** "Content language" in view before it, in the menu on a phone. */
    words?: boolean;
  } = $props();
  const read = getShell()!;
  const shell = $derived(read());
  const label = $derived(ui(shell.locale)('admin.locale.switch'));
</script>

{#if shell.content}
  {@const { current, locales, back } = shell.content}
  <form
    class="admin-bar-locale admin-content-locale"
    method="post"
    action="{shell.base}/content-locale"
  >
    <input type="hidden" name="return" value={back} />
    {#if words}<span>{label}</span>{/if}
    <LocaleSwitch
      {label}
      locale={shell.locale}
      locales={locales.map((l) => ({ locale: l, state: 'ok', current: l === current }))}
    />
  </form>
{/if}
