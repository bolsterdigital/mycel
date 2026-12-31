<!-- What the bar holds from 60rem, as the first rows of the menu on a phone, each with its word:
     there the bar is only the site's name and Menu. They stand before the navigation and not in it,
     since that landmark holds the screens of this site. The markup is there twice and one of the two
     is never displayed. Rejected: one copy that CSS moves about, whose focus order would follow the
     wrong one of the two places. -->
<script lang="ts">
  import SiteLink from '../nav/SiteLink.svelte';
  import BarEnd from './BarEnd.svelte';
  import ContentLocale from './ContentLocale.svelte';
  import { getShell } from './shell.js';

  const read = getShell()!;
  const shell = $derived(read());
</script>

<BarEnd words />
<SiteLink href={shell.view?.href} locale={shell.locale} front={!shell.view?.item} />
<ContentLocale words />
