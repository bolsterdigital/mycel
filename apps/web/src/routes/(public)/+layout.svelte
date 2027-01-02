<script lang="ts">
  import '#lib/theme/base.css';
  import SiteAnnouncement from '#lib/components/SiteAnnouncement.svelte';
  import SiteFooter from '#lib/components/SiteFooter.svelte';
  import SiteHeader from '#lib/components/SiteHeader.svelte';
  import TeamBar from '#lib/components/TeamBar.svelte';
  import { languageLinks } from '#lib/public/language-links.js';
  import { page } from '$app/state';
  import { ui } from '../../i18n/index.js';
  import type { LayoutProps } from './$types';

  let { children, data }: LayoutProps = $props();
  // The floating pairs (MY-269 PR 2), render-blocking so the module listens before the first
  // render's `pagereveal`. A fixed string: `blocking` is not in Svelte's element types yet, and a
  // spread makes Svelte add inline `onload`/`onerror` handlers, which the CSP refuses. Rejected:
  // augmenting `svelte/elements`, a `declare module` the one-home gate keeps for ports.
  const TRANSITIONS_TAG =
    '<script type="module" src="/_site/transitions.js" blocking="render"></' + 'script>';
  const t = $derived(ui(data.locale));
  // The menus mark the page they lead to (`aria-current`), and open its branch in the panel.
  const current = $derived(page.url.pathname);
  const languages = $derived(
    page.data.navigationLanguages ??
      (page.data.head?.alternates
        ? languageLinks(page.data.head.alternates)
        : (data.chrome?.languages ?? []))
  );
</script>

<svelte:head>
  {#if data.theme}
    {#each data.theme.preload as font (font)}
      <link rel="preload" href={font} as="font" type="font/woff2" crossorigin="anonymous" />
    {/each}
    <link rel="stylesheet" href={data.theme.href} />
    {#if data.theme.transitions}{@html TRANSITIONS_TAG}{/if}
    <meta
      name="theme-color"
      media="(prefers-color-scheme: light)"
      content={data.theme.colors.light}
    />
    <meta
      name="theme-color"
      media="(prefers-color-scheme: dark)"
      content={data.theme.colors.dark}
    />
    <meta name="color-scheme" content="light dark" />
  {/if}
  {#each data.feeds as feed (feed.href)}
    <link rel="alternate" type={feed.type} href={feed.href} title={feed.title} />
  {/each}
  {#if data.siteHead}
    <link rel="manifest" href={data.siteHead.manifest} />
    {#if data.siteHead.tdmReservation}<meta name="tdm-reservation" content="1" />{/if}
  {/if}
  {#if data.chrome?.logo}
    <link rel="icon" href={data.chrome.logo.src} type="image/webp" />
    {#if data.siteHead?.touchIcon}<link
        rel="apple-touch-icon"
        href={data.siteHead.touchIcon}
      />{/if}
  {:else}
    <link rel="icon" href="data:," />
  {/if}
</svelte:head>

{#if data.chrome}
  <a class="public-skip" href="#public-main">{t('public.skip')}</a>
  <!-- From the page and not from this layout, so a page that shows none (a thank-you, a 404) has
       none, and the page's ETag knows it (ADR 045 rules 7 and 10). -->
  {#if page.data.announcement}
    <SiteAnnouncement bar={page.data.announcement} locale={data.locale} />
  {/if}
  <SiteHeader
    chrome={data.chrome}
    locale={data.locale}
    {current}
    {languages}
    readingProgress={page.data.readingProgress}
  />
{/if}
<div id="public-main" data-page-transitions={data.theme?.transitions ? '' : undefined}>
  {@render children()}
</div>
{#snippet footer(chrome: NonNullable<typeof data.chrome>)}<SiteFooter
    {chrome}
    credit={data.credit}
    locale={data.locale}
    {current}
    consentHref={page.data.consent?.choiceHref ?? null}
  />{/snippet}
{#if data.chrome && !data.team}{@render footer(data.chrome)}{:else if data.chrome && data.team}
  <!-- A branch of its own, not a second choice after the footer: that would leave its empty marker
       in every page, and a visitor's page is to the byte what it is without the bar (ADR 047
       rule 11). For the same reason this comment stands here: above the choice it adds a space. -->
  {@render footer(data.chrome)}
  <TeamBar
    bar={data.team}
    opened={!page.error && (page.data.view ?? 'item') === 'item'}
    locale={data.locale}
  />
{/if}
