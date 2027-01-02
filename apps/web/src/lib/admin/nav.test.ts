import { describe, expect, it } from 'vitest';
import { ui } from '../../i18n/index.js';
import {
  inNewsletter,
  MANAGE,
  navEntries,
  newsletterEntries,
  screensOf,
  SETTINGS,
  type NavEntry,
} from './nav.js';

const t = ui('en');
const base = '/admin/probe';
const at = (url: string, capabilities: string[] = ['tenant:admin']) => {
  const u = new URL(url, 'http://x');
  return navEntries({ base, pathname: u.pathname, search: u.search, capabilities, t });
};
const links = (entry: NavEntry | undefined) => entry?.groups.flatMap((g) => g.links) ?? [];
const labels = (entry: NavEntry | undefined) => links(entry).map((l) => l.label);
/** The groups as someone reads them: the heading with what stands under it. */
const headed = (entry: NavEntry | undefined) =>
  entry?.groups.map((g) => [g.label, g.links.map((l) => l.label)]);

describe('admin navigation data (#114)', () => {
  it('supplies every permitted destination to closed native groups outside both', () => {
    const [manage, settings] = at(`${base}/content?type=page`);
    expect(manage).toMatchObject({ id: 'manage', label: 'Manage', current: false });
    expect(labels(manage)).toEqual(screensOf(MANAGE).map((screen) => t(screen.label)));
    expect(settings).toMatchObject({ id: 'settings', label: 'Settings', current: false });
    expect(labels(settings)).toEqual(screensOf(SETTINGS).map((screen) => t(screen.label)));
  });

  it('has the screens of Manage in three groups of five, on its own page and on each screen', () => {
    expect(headed(at(`${base}/beheer`)[0])).toEqual([
      [
        'Audience',
        ['Forms', 'Supporters', 'Welcome mails', 'Donations', 'Reader access', 'Paywall'],
      ],
      ['Site and team', ['Team', 'Domains', 'Launch', 'Usage and limits', 'Export']],
      ['Technical', ['Connections', 'API access', 'AI assistance', 'Status', 'Log']],
    ]);
    expect(links(at(`${base}/beheer`)[0]).some((l) => l.current)).toBe(false);
    for (const screen of screensOf(MANAGE)) {
      const [manage, settings] = at(`${base}/${screen.path}`);
      expect(manage!.current, screen.path).toBe(true);
      expect(
        links(manage)
          .filter((l) => l.current)
          .map((l) => l.href)
      ).toEqual([`${base}/${screen.path}`]);
      expect(settings!.current, screen.path).toBe(false);
    }
  });

  it('keeps the sections of /site apart: the look under Settings, API access under Manage', () => {
    const look = ['General', 'Theme', 'Logo and wordmark', 'Footer text', 'Navigation'];
    for (const screen of screensOf(SETTINGS)) {
      const [manage, settings] = at(`${base}/${screen.path}`);
      expect(settings!.current, screen.path).toBe(true);
      // One list needs no heading.
      expect(headed(settings)).toEqual([[undefined, look]]);
      expect(manage!.current).toBe(false);
    }
    // An unknown section is General, as the settings page itself decides.
    const [, settings] = at(`${base}/site?section=nonsense`);
    expect(links(settings).find((l) => l.current)?.label).toBe('General');
  });

  it('leaves out what a member may not open, a group with nothing left and such an entry', () => {
    const author = at(`${base}/content`, ['content:read', 'content:write', 'media:read']);
    expect(author.map((e) => e.id)).toEqual(['manage', 'settings']);
    expect(headed(author[0])).toEqual([['Audience', ['Forms']]]);
    const reader = at(`${base}/content`, ['content:read']);
    expect(reader).toEqual([]);
    const linked = at(`${base}/connections`, ['connections:read']);
    expect(linked.map((e) => e.id)).toEqual(['manage']);
    expect(headed(linked[0])).toEqual([['Technical', ['Connections']]]);
  });
});

describe('the newsletter menu', () => {
  const newsletter = (pathname: string, capabilities: string[] = ['tenant:admin']) =>
    newsletterEntries({ base, pathname, capabilities, t });

  it('lists Editions, Lists, Subscribers and Settings and marks the screen and what is below it', () => {
    expect(newsletter(`${base}/nieuwsbrief/lijsten`)).toEqual([
      { href: `${base}/nieuwsbrief/edities`, label: 'Editions', icon: 'newspaper', current: false },
      { href: `${base}/nieuwsbrief/lijsten`, label: 'Lists', icon: 'list', current: true },
      { href: `${base}/nieuwsbrief/abonnees`, label: 'Subscribers', icon: 'users', current: false },
      {
        href: `${base}/nieuwsbrief/instellingen`,
        label: 'Settings',
        icon: 'settings',
        current: false,
      },
    ]);
    const below = newsletter(`${base}/nieuwsbrief/edities/0198c0de-0000-7000-8000-000000000001`);
    expect(below.filter((e) => e.current).map((e) => e.label)).toEqual(['Editions']);
  });

  it('leaves out Lists and Subscribers for a member without supporters:read', () => {
    expect(newsletter(`${base}/nieuwsbrief/edities`, ['content:read']).map((e) => e.label)).toEqual(
      ['Editions']
    );
    expect(newsletter(`${base}/nieuwsbrief/edities`, ['media:read'])).toEqual([]);
  });

  it('knows which routes are the newsletter, and that a lookalike is not', () => {
    expect(inNewsletter(base, `${base}/nieuwsbrief`)).toBe(true);
    expect(inNewsletter(base, `${base}/nieuwsbrief/abonnees`)).toBe(true);
    expect(inNewsletter(base, `${base}/nieuwsbrieven`)).toBe(false);
    expect(inNewsletter(base, `${base}/content`)).toBe(false);
  });
});
