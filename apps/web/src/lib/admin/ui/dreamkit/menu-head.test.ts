// The head of the admin's menu as the server sends it. Without the platform setting it is the name of
// the product, a link to the list of sites, and the menu of a phone ends with the screens of the site.
// With it, both hold the services of Dreamkit in the order of their shared menu. Where the panel lies,
// what closes it and how it reads is measured in the browser (e2e/lib/navigation/dreamkit-menu.ts).
import { describe, expect, it } from 'vitest';
import type { Component } from 'svelte';
import { render } from 'svelte/server';
import MenuEnd from './MenuEnd.svelte';
import MenuHead from './MenuHead.svelte';
import { SHELL } from '../bar/shell.js';

const html = (part: Component, shell: { locale: string; dreamkit: boolean }) =>
  render(part, { context: new Map([[SHELL, () => shell]]) }).body.replace(/<!--[^]*?-->/g, '');

/** Each service: where it leads, every word in its row, and whether it opens in a tab of its own. */
const rows = (out: string) =>
  [...out.matchAll(/<a class="dreamkit-menu__service" href="([^"]*)"([^>]*)>([^]*?)<\/a>/g)].map(
    ([, href, attributes, inner]) => [
      href,
      ...[...inner!.matchAll(/>([^<>]*\w[^<>]*)</g)].map(([, words]) => words),
      ...(attributes!.includes('aria-current="true"') ? ['current'] : []),
      ...(/ target="_blank" aria-describedby="new-tab"/.test(attributes!) ? ['new tab'] : []),
    ]
  );

const SERVICES = {
  nl: [
    ['https://portal.dreamkit.eu/', 'Portaal', 'Projecten en facturen', 'new tab'],
    ['https://docs.dreamkit.eu/', 'Docs', 'Handleidingen en Academy', 'new tab'],
    ['https://support.dreamkit.eu/', 'Support', 'Vragen stellen en volgen', 'new tab'],
    ['/admin?all', 'Dreamkit CMS', 'Je website beheren', 'Je bent hier', 'current'],
  ],
  en: [
    ['https://portal.dreamkit.eu/', 'Portal', 'Projects and invoices', 'new tab'],
    ['https://docs.dreamkit.eu/', 'Docs', 'Guides and Academy', 'new tab'],
    ['https://support.dreamkit.eu/', 'Support', 'Ask and follow up on questions', 'new tab'],
    ['/admin?all', 'Dreamkit CMS', 'Manage your website', 'You are here', 'current'],
  ],
};

describe('the head of the menu', () => {
  it('is the name of the product without the setting, and adds nothing on a phone', () => {
    for (const locale of ['nl', 'en']) {
      const shell = { locale, dreamkit: false };
      expect(html(MenuHead, shell)).toMatch(
        /^<a class="admin-brand" href="\/admin\?all"><img src="[^"]+" alt="" width="24" height="24"\/><span>Dreamkit CMS<\/span><\/a>$/
      );
      expect(html(MenuEnd, shell)).toBe('');
    }
  });

  it('has the services in a native disclosure with the setting, this one last', () => {
    for (const locale of ['nl', 'en'] as const) {
      const out = html(MenuHead, { locale, dreamkit: true });
      expect(rows(out)).toEqual(SERVICES[locale]);
      // nav.js closes what lies over the page by the last child of its <details>.
      expect(out).toMatch(
        /^<details class="dreamkit-menu" data-over-page=""><summary class="dreamkit-menu__trigger"><span class="dreamkit-menu__grid" aria-hidden="true"><\/span><span>Dreamkit<\/span><\/summary> ?<nav class="dreamkit-menu__panel" aria-label="Dreamkit">[^]*<\/nav><\/details>$/
      );
    }
  });

  it('has the same rows on a phone, in the menu itself and not behind a press', () => {
    for (const locale of ['nl', 'en'] as const) {
      const out = html(MenuEnd, { locale, dreamkit: true });
      expect(rows(out)).toEqual(SERVICES[locale]);
      expect(out).not.toMatch(/<details|data-over-page/);
    }
  });
});
