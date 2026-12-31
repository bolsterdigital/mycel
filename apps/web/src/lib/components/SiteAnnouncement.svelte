<!-- The announcement bar above the site header (ADR 045): what a site has going on now, on every
     page but the ones where it would be in the way. The whole bar is one link, recognisable at rest
     by its underlined action words and their arrow; beside the words stands at most one object, a
     campaign's count as a tally counter or an event's date as calendar blocks.

     The page's loader decides what it says and whether it is there (`siteBar`), so this only renders
     `bar`. The tiles and the blocks are a picture of one phrase, which a screen reader gets instead.
     No form: it would make every page of the site `no-store`. With `bar.live` a script keeps the
     count up to date (`static/_site/live-tally.js`) and shows the button that pauses it, which
     stands beside the link and keeps its place from the start, so nothing moves. The `{' '}` are
     the spaces between the words; without them the last word of one part and the first of the next
     are one word, and break in the middle.
     Rejected: a close button (it needs a choice kept in the visitor's browser, and the bar scrolls
     away with the page), and a link per part (three stops with one destination). -->
<script lang="ts">
  import type { AnnouncementBar } from '../public/announcement.js';
  import { ui } from '../../i18n/index.js';

  let { bar, locale }: { bar: AnnouncementBar; locale: string } = $props();
  const t = $derived(ui(locale));
  const device = $derived(bar.device);
  const live = $derived(device?.kind === 'tally' && bar.live ? device.live : null);
</script>

<svelte:head>
  {#if live}<script type="module" src="/_site/live-tally.js"></script>{/if}
</svelte:head>

<aside
  class="site-announcement"
  aria-label={t('public.announcement.landmark')}
  data-device={device?.kind}
  data-live={live ? bar.live : undefined}
  data-spoken={live?.spoken}
  data-single={live?.single}
  data-several={live?.several}
>
  <div class="sa-inner">
    <a class="sa-link" href={bar.href}>
      <span class="sa-message">
        <span class="sa-what"
          ><strong class="sa-label">{bar.label}</strong>{' '}<span class="sa-text">{bar.text}</span
          ></span
        >{' '}<span class="sa-action"
          ><span class="sa-action-words">{bar.action}</span>&nbsp;<span
            class="sa-arrow"
            aria-hidden="true">→</span
          ></span
        >
      </span>
      {#if device?.kind === 'tally'}
        <span class="sa-device" data-device="tally">
          <span class="site-hidden-word">{device.spoken}</span>
          <span class="sa-wheels" aria-hidden="true"
            >{#if device.unit}<span class="sa-unit">{device.unit}</span
              >{/if}{#each device.digits as { digit, group }, i (i)}<span
                class="sa-wheel"
                data-group={group ? '' : undefined}>{digit}</span
              >{/each}{#if device.more}<span class="sa-more">+</span>{/if}</span
          >
          <span class="sa-caption" aria-hidden="true"
            ><span class="sa-rest">{device.caption}</span>{#if live}<span class="sa-news"
                ><span class="sa-news-done"></span><span class="sa-news-todo"></span></span
              >{/if}</span
          >
        </span>
      {:else if device?.kind === 'date'}
        <span class="sa-device" data-device="date">
          <time class="site-hidden-word" datetime={device.startsAt}>{device.spoken}</time>
          <span class="sa-date" aria-hidden="true"
            ><span class="sa-block">{device.weekday}</span><span class="sa-block sa-block-day"
              >{device.day}</span
            ><span class="sa-block">{device.month}</span></span
          >
          <span class="sa-caption" aria-hidden="true">{device.caption}</span>
        </span>
      {/if}
    </a>
    <!-- Both words share one place, so pressing it never moves the bar; the hidden one has no name. -->
    {#if live}
      <button type="button" class="sa-pause" hidden
        ><span class="sa-pause-words"
          ><span class="sa-pause-on">{t('public.announcement.pause')}</span><span
            class="sa-pause-off">{t('public.announcement.resume')}</span
          ></span
        ></button
      >
    {/if}
  </div>
</aside>
