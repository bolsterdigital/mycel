<!-- The team's bar under a page of the site (ADR 047 rule 11): who holds a view pass goes from a
     mistake on the page to its edit screen in one click. Only the answer to a pass holder has it, so
     its stylesheet is linked from here and nobody else downloads it. HTML and CSS alone: hiding it
     is a form post. It comes last in the page, after the footer, as a landmark of its own, and it
     speaks the language of the page it stands under.

     Where the long words do not fit, a link shows a shorter one and keeps the long one as its name.
     Both are whole in the catalogue, since a language need not begin with the short one.
     Rejected: the site's buttons and colours (it would look like part of the site, and a theme would
     decide whether it can be read), and a script that remembers the choice to hide (the pass does). -->
<script lang="ts">
  import type { TeamBar } from '#lib/server/public/closed/bar.js';
  import { ui } from '../../i18n/index.js';

  let {
    bar,
    opened,
    locale,
  }: {
    bar: TeamBar;
    /** The page shows what its address is about, so what that is can be edited. */
    opened: boolean;
    locale: string;
  } = $props();
  const t = $derived(ui(locale));
</script>

{#snippet link(kind: 'main' | 'plain', href: string, name: string, short: string)}
  <a class="site-strip-{kind}" {href} aria-label={name}
    ><span class="site-strip-long">{name}</span><span class="site-strip-short">{short}</span></a
  >
{/snippet}

<svelte:head><link rel="stylesheet" href="/_site/site-strip.css" /></svelte:head>

<aside class="site-strip" aria-label={t('site.team.landmark')}>
  <div class="site-strip-row">
    <div class="site-strip-group">
      {#if bar.edit && opened}
        {@render link('main', bar.edit, t('site.team.edit'), t('site.team.edit.short'))}
      {/if}
      {@render link('plain', bar.admin, t('site.team.admin'), t('site.team.admin.short'))}
    </div>
    <form method="post" action={bar.hide} class="site-strip-group">
      <input type="hidden" name="return" value={bar.back} />
      <span class="site-strip-note">{t('site.team.note')}</span>
      <button type="submit" class="site-strip-plain">{t('site.team.hide')}</button>
    </form>
  </div>
</aside>
