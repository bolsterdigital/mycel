// The one link from a screen to the site: what it says, and that it is absent without an address.
import { expect, it } from 'vitest';
import { render } from 'svelte/server';
import SiteLink from './SiteLink.svelte';

const html = (props: { href: string | null | undefined; front?: boolean }) =>
  render(SiteLink, { props: { locale: 'nl', ...props } }).body.replace(/<!--[^]*?-->/g, '');

it('opens in a new tab and says so, with words for the page or for the whole site', () => {
  const page = html({ href: 'https://otterdam.example/over-ons' });
  expect(page).toMatch(/^<a class="ui-button link" href="https:\/\/otterdam\.example\/over-ons"/);
  expect(page).toContain('target="_blank"');
  expect(page).toContain('aria-describedby="new-tab"');
  expect(page).toMatch(/<\/svg>Bekijk op de site<\/a>$/);
  expect(html({ href: 'https://otterdam.example/', front: true })).toMatch(/Bekijk de site<\/a>$/);
});

it('is no link without an address', () => {
  for (const href of [null, undefined]) expect(html({ href })).toBe('');
});
