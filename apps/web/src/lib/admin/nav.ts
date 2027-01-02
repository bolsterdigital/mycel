// The admin's menu as data (Jaap's navigation choices of 2026-10-31): one file says which
// screen sits where, under which label and for which capability, and the shell only renders it.
// Two entries hold the rarer screens: Manage (who and what runs the site: team, domains,
// connections, status) and Settings (how the site looks and works). Each lists its screens under
// native disclosures, including while you are elsewhere. Manage has sixteen of them, too many for
// one list to find something in, so they stand in three groups by whom the work is about: the
// people who follow the site, the site with its team, and the technique under it. The same groups
// head the overview page of Manage. Addresses do not move: API access, AI assistance and usage stay
// sections of `/site`, they only appear under Manage.
// Rejected: sections named by each screen's page data (the menu could not show a screen's place
// before you opened it, and two screens could each claim the same section), one Settings entry
// with four groups (Jaap: "een lijst met gebruikers zijn geen instellingen"), and a main entry of
// its own for the first group, for which a laptop screen has no row left.
import type { UiKey } from '../../i18n/index.js';
import type { IconName } from './ui/icons.js';

/** The capabilities the shell knows of; `tenant:admin` opens every screen. */
export type NavCapability =
  | 'content:read'
  | 'content:write'
  | 'content:publish'
  | 'media:read'
  | 'connections:read'
  | 'supporters:read'
  | 'donations:read'
  | 'tenant:admin';

/** One screen: where it lives, under which label, for whom. */
export interface NavScreen {
  /** Path below `/admin/<tenant>/`, with a `?section=` when the screen is a section of a page. */
  path: string;
  label: UiKey;
  needs: NavCapability;
  /** One sentence for an overview page: what you do there. */
  hint: UiKey;
}

/** Screens that belong together, under a heading unless they are all the section has. */
export interface NavScreens {
  label?: UiKey;
  screens: readonly NavScreen[];
}

/** An entry that opens a list of screens. */
export interface NavSection {
  id: 'manage' | 'settings';
  label: UiKey;
  icon: IconName;
  /** Where the entry itself leads. */
  path: string;
  groups: readonly NavScreens[];
}

export const MANAGE: NavSection = {
  id: 'manage',
  label: 'admin.nav.manage',
  icon: 'wrench',
  path: 'beheer',
  groups: [
    {
      label: 'admin.nav.group.audience',
      screens: [
        {
          path: 'forms',
          label: 'admin.forms.title',
          needs: 'content:write',
          hint: 'admin.forms.intro',
        },
        {
          path: 'supporters',
          label: 'admin.supporters.title',
          needs: 'supporters:read',
          hint: 'admin.supporters.hint',
        },
        {
          path: 'welcome-mails',
          label: 'admin.nav.welcome',
          needs: 'supporters:read',
          hint: 'admin.welcome.hint',
        },
        {
          path: 'donations',
          label: 'admin.donations.title',
          needs: 'donations:read',
          hint: 'admin.donations.hint',
        },
        {
          path: 'access',
          label: 'admin.nav.tiers',
          needs: 'content:publish',
          hint: 'admin.manage.hint.tiers',
        },
        {
          path: 'paywall',
          label: 'admin.nav.paywall',
          needs: 'content:publish',
          hint: 'admin.manage.hint.paywall',
        },
      ],
    },
    {
      label: 'admin.nav.group.team',
      screens: [
        {
          path: 'leden',
          label: 'admin.nav.members',
          needs: 'tenant:admin',
          hint: 'admin.manage.hint.members',
        },
        {
          path: 'domeinen',
          label: 'admin.nav.domains',
          needs: 'tenant:admin',
          hint: 'admin.manage.hint.domains',
        },
        {
          path: 'livegang',
          label: 'admin.nav.launch',
          needs: 'tenant:admin',
          hint: 'admin.manage.hint.launch',
        },
        {
          path: 'site?section=usage',
          label: 'admin.dashboard.usage',
          needs: 'tenant:admin',
          hint: 'admin.manage.hint.usage',
        },
        {
          path: 'export',
          label: 'admin.nav.export',
          needs: 'tenant:admin',
          hint: 'admin.manage.hint.export',
        },
      ],
    },
    {
      label: 'admin.nav.group.technical',
      screens: [
        {
          path: 'connections',
          label: 'admin.nav.connections',
          needs: 'connections:read',
          hint: 'admin.manage.hint.connections',
        },
        {
          path: 'site?section=api',
          label: 'admin.access.title',
          needs: 'tenant:admin',
          hint: 'admin.manage.hint.api',
        },
        {
          path: 'site?section=assist',
          label: 'admin.nav.assist',
          needs: 'tenant:admin',
          hint: 'admin.manage.hint.assist',
        },
        {
          path: 'status',
          label: 'admin.nav.status',
          needs: 'tenant:admin',
          hint: 'admin.manage.hint.status',
        },
        {
          path: 'status/audit',
          label: 'admin.audit.title',
          needs: 'tenant:admin',
          hint: 'admin.manage.hint.audit',
        },
      ],
    },
  ],
};

export const SETTINGS: NavSection = {
  id: 'settings',
  label: 'admin.nav.settings',
  icon: 'settings',
  path: 'site',
  groups: [
    {
      screens: [
        {
          path: 'site',
          label: 'admin.site.general',
          needs: 'content:write',
          hint: 'admin.manage.hint.general',
        },
        {
          path: 'site?section=theme',
          label: 'admin.site.theme',
          needs: 'content:write',
          hint: 'admin.manage.hint.theme',
        },
        {
          path: 'site?section=brand',
          label: 'admin.site.brand',
          needs: 'content:write',
          hint: 'admin.manage.hint.brand',
        },
        {
          path: 'site?section=chrome',
          label: 'admin.nav.footer',
          needs: 'content:write',
          hint: 'admin.manage.hint.footer',
        },
        {
          path: 'navigation',
          label: 'admin.nav.navigation',
          needs: 'content:write',
          hint: 'admin.manage.hint.navigation',
        },
      ],
    },
  ],
};

export const SECTIONS = [MANAGE, SETTINGS] as const;

/** Every screen of a section, whatever group it stands in. */
export const screensOf = (section: NavSection) => section.groups.flatMap((g) => g.screens);

/** Whether a member with these capabilities may open a screen. */
export const opens = (capabilities: readonly string[], needs: NavCapability) =>
  capabilities.includes('tenant:admin') || capabilities.includes(needs);

/** Whether a screen is the page at `pathname` + `search` (both below the tenant's base). */
export function isScreen(screen: NavScreen, base: string, pathname: string, search: string) {
  const [path, query] = screen.path.split('?') as [string, string | undefined];
  if (pathname !== `${base}/${path}`) return false;
  const section = new URLSearchParams(search).get('section');
  if (query) return section === new URLSearchParams(query).get('section');
  // `/site` without a known section is General, as the page itself decides.
  if (path !== 'site') return true;
  return (
    !section ||
    !SECTIONS.some((s) => screensOf(s).some((x) => x.path === `site?section=${section}`))
  );
}

export interface NavLink {
  href: string;
  label: string;
  current: boolean;
  hint: string;
}

export interface NavEntry {
  id: NavSection['id'];
  href: string;
  label: string;
  icon: IconName;
  current: boolean;
  groups: { label: string | undefined; links: NavLink[] }[];
}

/**
 * Every permitted screen is present for the native disclosure, regardless of the current route.
 * A group without a permitted screen is left out with its heading, and so is an entry without one.
 * Visibility is never an authorization check.
 */
export function navEntries(input: {
  base: string;
  pathname: string;
  search: string;
  capabilities: readonly string[];
  t: (key: UiKey) => string;
}): NavEntry[] {
  const { base, pathname, search, capabilities, t } = input;
  return SECTIONS.flatMap((section) => {
    const groups = section.groups.flatMap(({ label, screens }) => {
      const links = screens
        .filter((s) => opens(capabilities, s.needs))
        .map((s) => ({
          href: `${base}/${s.path}`,
          label: t(s.label),
          hint: t(s.hint),
          current: isScreen(s, base, pathname, search),
        }));
      return links.length ? [{ label: label && t(label), links }] : [];
    });
    if (!groups.length) return [];
    // An entry's own page counts only when it is not one of its screens: `/site?section=api` is
    // Manage's, though Settings leads to `/site`.
    const own =
      pathname === `${base}/${section.path}` &&
      !screensOf(section).some((s) => s.path === section.path);
    const inside = own || groups.some((g) => g.links.some((l) => l.current));
    return [
      {
        id: section.id,
        href: `${base}/${section.path}`,
        label: t(section.label),
        icon: section.icon,
        current: inside,
        groups,
      },
    ];
  });
}

/**
 * The newsletter's own menu (ADR 042 rule 4): its screens below `/admin/<tenant>/`, in
 * the order of the newsletter's work. The shell shows this menu instead of the site's on every
 * route under `nieuwsbrief/`, on the same session and capabilities. Insights joins
 * when it has something to show; the menu never offers an empty screen.
 * Rejected: a third group in the site's menu (the newsletter would stay a corner of the site
 * admin, which is what ADR 042 rule 4 moves it out of) and "Campaigns" for the editions (in Mycel
 * a campaign is a petition or an action, which you put in an edition).
 */
export const NEWSLETTER_PATH = 'nieuwsbrief';

export const NEWSLETTER: readonly (NavScreen & { icon: IconName })[] = [
  {
    path: 'nieuwsbrief/edities',
    label: 'admin.newsletter.nav.editions',
    needs: 'content:read',
    hint: 'admin.newsletter.editions.intro',
    icon: 'newspaper',
  },
  {
    path: 'nieuwsbrief/lijsten',
    label: 'admin.newsletter.nav.lists',
    needs: 'supporters:read',
    hint: 'admin.newsletter.lists.intro',
    icon: 'list',
  },
  {
    path: 'nieuwsbrief/abonnees',
    label: 'admin.newsletter.nav.subscribers',
    needs: 'supporters:read',
    hint: 'admin.newsletter.subscribers.intro',
    icon: 'users',
  },
  {
    path: 'nieuwsbrief/instellingen',
    label: 'admin.newsletter.nav.settings',
    needs: 'tenant:admin',
    hint: 'admin.newsletter.settings.intro',
    icon: 'settings',
  },
];

/** Whether `pathname` is in the newsletter's part of the admin of `base`. */
export const inNewsletter = (base: string, pathname: string) =>
  pathname === `${base}/${NEWSLETTER_PATH}` || pathname.startsWith(`${base}/${NEWSLETTER_PATH}/`);

/**
 * The newsletter menu for one member: the screens they may open, the current one marked by its
 * path or anything below it (an edition under Editions). Visibility is never an authorization
 * check; each screen's load asks its own use case.
 */
export function newsletterEntries(input: {
  base: string;
  pathname: string;
  capabilities: readonly string[];
  t: (key: UiKey) => string;
}): { href: string; label: string; icon: IconName; current: boolean }[] {
  const { base, pathname, capabilities, t } = input;
  return NEWSLETTER.filter((s) => opens(capabilities, s.needs)).map((s) => {
    const href = `${base}/${s.path}`;
    return {
      href,
      label: t(s.label),
      icon: s.icon,
      current: pathname === href || pathname.startsWith(`${href}/`),
    };
  });
}
