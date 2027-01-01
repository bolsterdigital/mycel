// The bar over every admin screen, as the server sends it: what stands in it and in which order, that
// every icon has its words, and that an edit screen has the same two ends around its own actions.
// Where it stands, how it breaks and what stays in view is measured in the browser
// (e2e/lib/navigation/top-bar.ts).
import { describe, expect, it } from 'vitest';
import { createRawSnippet, type Component } from 'svelte';
import { render } from 'svelte/server';
import EditPage from '../page/EditPage.svelte';
import ClosedSite from './ClosedSite.svelte';
import ItemBar from './ItemBar.svelte';
import MenuTop from './MenuTop.svelte';
import TopBar from './TopBar.svelte';
import { SHELL, type Shell } from './shell.js';

const base = '/admin/otterdam';
const shell: Shell = {
  locale: 'nl',
  base,
  path: `${base}/media`,
  siteName: 'Otterdam',
  siteLocale: 'nl',
  closed: false,
  view: { href: 'https://otterdam.example/', item: false },
  content: { current: 'nl', locales: ['nl', 'en'], back: `${base}/media` },
  account: { name: 'Ada', email: 'ada@otterdam.example' },
  unread: 0,
  dreamkit: false,
};
const snippet = (markup: string) => createRawSnippet(() => ({ render: () => markup }));
const html = <P extends Record<string, unknown>>(
  component: Component<P>,
  props: P,
  over: Partial<Shell> | null = {}
) =>
  render(component as Component<Record<string, unknown>>, {
    props,
    context: new Map(over ? [[SHELL, () => ({ ...shell, ...over })]] : []),
  }).body.replace(/<!--[^]*?-->/g, '');
/** The words of every link and button, in the order of the page. */
const controls = (out: string) =>
  [...out.matchAll(/<(a|button|summary)\b([^>]*)>([^]*?)<\/\1>/g)].map(
    ([, , attributes, inner]) =>
      /aria-label="([^"]*)"/.exec(attributes!)?.[1] ??
      inner!
        .replace(/<svg[^]*?<\/svg>|<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
  );

describe('the bar over an ordinary screen', () => {
  it('has the site at its start and the notifications and the account at its end, all in words', () => {
    const out = html(TopBar, {});
    expect(out).toMatch(/^<header class="admin-bar"><div class="admin-bar-start">/);
    expect(controls(out)).toEqual([
      'Menu inklappen Menu uitklappen',
      'Otterdam',
      'nl',
      'en',
      'Bekijk de site',
      'Meldingen',
      expect.stringMatching(/Je account$/),
      'Profiel',
      'Terug naar je sites',
      'Uitloggen',
    ]);
    expect(out).toContain(`<a class="admin-site-name" href="${base}" lang="nl">`);
    expect(out).toContain(`action="${base}/content-locale"`);
    expect(out).toMatch(/<details class="admin-account"[^>]* data-over-page="">/);
  });
  it('gives the name of the site its own language in an admin that speaks another', () => {
    const out = html(TopBar, {}, { locale: 'en' });
    expect(out).toContain('View the site');
    expect(out).toContain(`<a class="admin-site-name" href="${base}" lang="nl">`);
  });
  it('leaves out what this site or this member does not have', () => {
    const out = html(TopBar, {}, { view: null, content: null, unread: null });
    expect(controls(out).slice(0, 3)).toEqual([
      'Menu inklappen Menu uitklappen',
      'Otterdam',
      expect.stringMatching(/Je account$/),
    ]);
  });
  it('says at the bell how many are new, and marks it on its own screen', () => {
    const out = html(TopBar, {}, { unread: 3, path: `${base}/meldingen` });
    const bell = /<a class="admin-bell admin-bar-icon"[^>]*>/.exec(out)![0];
    expect(bell).toContain('aria-label="Meldingen 3 nieuw"');
    expect(bell).toContain('aria-current="page"');
    expect(out).toContain('<small class="ui-attention-count">3</small>');
  });
});

describe('the same in the menu on a phone', () => {
  it('has every control as a row with its word, and the account opens in place', () => {
    const out = html(MenuTop, {}, { unread: 3 });
    expect(controls(out).slice(0, 2)).toEqual([
      'Meldingen 3 nieuw',
      expect.stringMatching(/Je account$/),
    ]);
    expect(out).toContain('<span>Taal van de inhoud</span>');
    expect(out).toContain('Bekijk de site</a>');
    expect(out).not.toMatch(/admin-bar-word|admin-bar-icon|data-over-page/);
    expect(out).toMatch(/<details class="admin-account">/);
    // On the profile the account is where the reader is, so it is open.
    expect(html(MenuTop, {}, { path: `${base}/profiel` })).toMatch(
      /<details class="admin-account" open="">/
    );
  });
});

describe('the bar of an edit screen', () => {
  const item = {
    locale: 'nl',
    back: { href: `${base}/content?type=article`, label: 'Artikelen' },
    save: { text: '', unsaved: 'Niet opgeslagen', saving: 'Opslaan…' },
    locales: snippet('<button>switch</button>'),
    actions: snippet('<a href="#preview">Voorbeeld</a>'),
    dock: snippet('<button>Opslaan</button>'),
  };
  const view = { href: 'https://otterdam.example/otters', item: true };
  it('stands between the same two ends, with its own switch and the link to the item', () => {
    const out = html(ItemBar, item, { view, content: null });
    expect(out).toMatch(/^<header class="ui-item-bar admin-bar">/);
    expect(controls(out).slice(0, 8)).toEqual([
      'Menu inklappen Menu uitklappen',
      'Otterdam',
      'switch',
      'Bekijk op de site',
      'Artikelen',
      'Voorbeeld',
      'Opslaan',
      'Meldingen',
    ]);
    expect(out).toContain('<div class="admin-bar-locale"><button>switch</button></div>');
    expect(out).not.toMatch(/<h1|content-locale/);
  });
  it('has the way back, a state in words and one save state that is read out', () => {
    const out = html(ItemBar, { ...item, state: 'Concept' }, { view });
    expect(out).toContain(`<a class="ui-item-bar-back" href="${item.back.href}">`);
    expect(out).toContain('<span class="ui-badge neutral">Concept</span>');
    expect(out.match(/data-save-state/g)).toHaveLength(1);
    expect(out).toContain('aria-live="polite"');
    // With the actions that stay at the bottom of a phone, not in the row above.
    expect(out.indexOf('ui-item-bar-dock')).toBeLessThan(out.indexOf('data-save-state'));
  });
  it('is only its own part as a sample, and without a shell around it', () => {
    for (const out of [
      html(ItemBar, { ...item, sample: true }),
      html(ItemBar, { locale: 'nl', back: item.back }, null),
    ]) {
      expect(out).toMatch(/^<header class="ui-item-bar">/);
      expect(out).not.toMatch(/admin-bar-start|admin-bar-end/);
    }
    expect(html(ItemBar, { locale: 'nl', back: item.back }, null)).not.toMatch(
      /ui-actions|ui-item-bar-dock/
    );
  });
  it('comes before <main>, which starts with the one <h1> and is where "Skip to content" lands', () => {
    const page = {
      title: 'Artikel bewerken',
      locale: 'nl',
      asideLabel: 'Publicatie',
      bar: snippet('<header>BAR</header>'),
      aside: snippet('<p>ASIDE</p>'),
      children: snippet('<p>FIELDS</p>'),
    };
    const out = html(EditPage, page, { closed: true });
    expect(out).toMatch(
      /<main class="page admin ui-edit-page" id="admin-main" tabindex="-1">\s*<h1 class="ui-visually-hidden">Artikel bewerken<\/h1>/
    );
    const order = ['BAR', 'admin-closed-site', '<main', 'FIELDS'].map((part) => out.indexOf(part));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(out.match(/<h1/g)).toHaveLength(1);
  });
});

it('a site that is not public says so on every screen, and a public one does not', () => {
  expect(html(ClosedSite, {}, { closed: true })).toContain('alleen jij en je team zien hem');
  expect(html(ClosedSite, {})).toBe('');
});
