// The main navigation as markup: what a list is called, which link is the current page, and that the
// screens under an entry are native links in a native disclosure. Where that disclosure opens, beside
// the menu or in it, is measured in the browser (e2e/lib/navigation/side-panel.ts).
import { describe, expect, it } from 'vitest';
import type { ComponentProps } from 'svelte';
import { render } from 'svelte/server';
import NavGroup from './NavGroup.svelte';

const html = (props: ComponentProps<typeof NavGroup>) =>
  render(NavGroup, { props }).body.replace(/<!--[^]*?-->/g, '');

const items = [
  { href: '/a', label: 'Pages', icon: 'file-text' as const, current: true },
  { href: '/b', label: 'Articles', icon: 'newspaper' as const },
];

/** Manage with a screen in each of two groups, and Settings with one list. */
const menu = (current: '/team' | '/theme' | '/manage' | undefined) => [
  {
    href: '/manage',
    label: 'Manage',
    icon: 'shield' as const,
    current: current === '/team' || current === '/manage',
    groups: [
      { label: 'Audience', links: [{ href: '/forms', label: 'Forms' }] },
      {
        label: 'Site and team',
        links: [{ href: '/team', label: 'Team', current: current === '/team' }],
      },
    ],
  },
  {
    href: '/site',
    label: 'Settings',
    icon: 'settings' as const,
    current: current === '/theme',
    groups: [{ links: [{ href: '/theme', label: 'Theme', current: current === '/theme' }] }],
  },
];

describe('NavGroup', () => {
  it('names its list by its label, not a heading, and marks the current link', () => {
    const out = html({ id: 'g', label: 'Content', items });
    expect(out).toContain('<p class="ui-navgroup-label" id="g-label">Content</p>');
    expect(out).toContain('<ul aria-labelledby="g-label">');
    expect(out).not.toMatch(/<h\d/);
    expect(out).toMatch(
      /<a href="\/a" aria-current="page"><svg class="ui-icon"[^]*?<span>Pages<\/span><\/a>/
    );
    expect(out).not.toMatch(/href="\/b" aria-current/);
    // Without screens under it an entry is a link and no disclosure.
    expect(out).not.toContain('<details');
  });

  it('has no label when none is given, and renders nothing without items', () => {
    expect(html({ id: 'g', items })).not.toContain('aria-labelledby');
    expect(html({ id: 'g', label: 'Library', items: [] })).toBe('');
  });

  it('keeps the screens under an entry in one native disclosure at a time, all closed', () => {
    for (const current of [undefined, '/team', '/theme', '/manage'] as const) {
      const out = html({ id: 'g', items: menu(current) });
      const opened = [...out.matchAll(/<details[^>]*>/g)].map(([tag]) => tag);
      const closed = '<details class="ui-navgroup-disclosure" name="g" data-over-page="">';
      expect(opened, current).toEqual([closed, closed]);
      expect(out).not.toMatch(/aria-expanded|onclick|<button/);
    }
  });

  it('starts with the overview and gives each group its label, a single list none', () => {
    const out = html({ id: 'g', items: menu(undefined) });
    expect([...out.matchAll(/<a href="([^"]+)"/g)].map(([, href]) => href)).toEqual([
      '/manage',
      '/forms',
      '/team',
      '/site',
      '/theme',
    ]);
    for (const [n, label] of ['Audience', 'Site and team'].entries()) {
      expect(out).toContain(`<p class="ui-navgroup-label" id="g-0-${n}">${label}</p>`);
      expect(out).toContain(`<ul aria-labelledby="g-0-${n}">`);
    }
    expect(out.match(/<ul aria-labelledby/g)).toHaveLength(2);
    const ids = [...out.matchAll(/ id="([^"]+)"/g)].map(([, id]) => id);
    expect(new Set(ids).size, 'every id once').toBe(ids.length);
  });

  it('marks the screen as the page and its entry and overview as where it is', () => {
    const out = html({ id: 'g', items: menu('/team') });
    expect(out).toMatch(/<summary aria-current="true">/);
    expect(out).toContain('<a href="/manage" aria-current="true">Manage</a>');
    expect(out).toContain('<a href="/team" aria-current="page">Team</a>');
    expect(out.match(/aria-current="page"/g)).toHaveLength(1);
    // On the overview itself that link is the page.
    expect(html({ id: 'g', items: menu('/manage') })).toContain(
      '<a href="/manage" aria-current="page">Manage</a>'
    );
  });
});
