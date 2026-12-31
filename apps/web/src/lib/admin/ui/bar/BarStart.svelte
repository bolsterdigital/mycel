<!-- The start of the bar: collapse the menu, the site, the language of its content and the way to
     the site itself. When the bar gets full the name gives way, over at most two lines; nothing else
     shrinks. -->
<script lang="ts">
  import type { Snippet } from 'svelte';
  import Icon from '../Icon.svelte';
  import SiteLink from '../nav/SiteLink.svelte';
  import ContentLocale from './ContentLocale.svelte';
  import { getShell } from './shell.js';
  import { ui } from '../../../../i18n/index.js';

  let {
    locales,
  }: {
    /** An edit screen's own switch, which saves what was typed first. */
    locales?: Snippet | undefined;
  } = $props();
  const read = getShell()!;
  const shell = $derived(read());
  const t = $derived(ui(shell.locale));
</script>

<div class="admin-bar-start">
  <button type="button" class="admin-bar-icon admin-collapse" data-nav-toggle
    ><span class="admin-collapse-close"
      ><Icon name="panel-left-close" /><span class="admin-bar-word"
        >{t('admin.shell.collapse')}</span
      ></span
    ><span class="admin-collapse-open"
      ><Icon name="panel-left-open" /><span class="admin-bar-word">{t('admin.shell.expand')}</span
      ></span
    ></button
  >
  <a class="admin-site-name" href={shell.base} lang={shell.siteLocale}
    ><span>{shell.siteName}</span></a
  >
  {#if locales}<div class="admin-bar-locale">{@render locales()}</div>{:else}<ContentLocale />{/if}
  <SiteLink href={shell.view?.href} locale={shell.locale} front={!shell.view?.item} />
</div>
