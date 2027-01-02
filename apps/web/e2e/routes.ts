// The routes of the generic UI gate (ui-gate.spec.ts): pages whose state the seed of
// scripts/e2e/e2e.mjs already holds, so the gate only opens them. A route that needs state a flow
// makes first (a stuck task, an uploaded image, a page with four publication actions) keeps its
// gate in that flow's spec, on the same lib/layout.ts.
// Rejected: a fixture hook per route (the setup of a flow would live twice, here and in its spec).

import { EXAMPLE_IDS } from '@mycel/core';

/** One page of the gate. */
export interface GateRoute {
  path: string;
  /** Narrows the actions measured, for a page that holds more than its subject. */
  within?: string;
  /** Open every `.ui-fold` disclosure before measuring. */
  folds?: boolean;
  /** Open the admin's ☰ menu (closed by default at 320 CSS px) before measuring. */
  menu?: boolean;
}

/** Admin routes, measured signed in as the seeded tenant admin in both admin locales. */
export const ADMIN_ROUTES: GateRoute[] = [
  { path: '/admin/probe', menu: true },
  ...['', '/new', '/groups', '/groups/new'].map((path) => ({
    path: `/admin/probe/people${path}`,
    within: 'main',
    folds: true,
  })),
  { path: '/admin/probe/navigation/placements', within: 'main' },
  { path: '/admin/probe/sections', within: 'main' },
  { path: '/admin/probe/sections/new', within: 'main', folds: true },
  { path: '/admin/probe/podcasts', within: 'main' },
  { path: '/admin/probe/podcasts/new', within: 'main', folds: true },
  { path: '/admin/probe/beheer', menu: true },
  { path: '/admin/probe/leden', within: 'main', folds: true },
  { path: '/admin/probe/domeinen', within: 'main', folds: true },
  ...[
    '',
    '?section=theme',
    '?section=brand',
    '?section=chrome',
    '?section=assist',
    '?section=usage',
  ].map((section) => ({
    path: `/admin/probe/site${section}`,
    within: 'main',
  })),
  { path: '/admin/probe/site?section=api', within: 'main', folds: true },
  { path: '/admin/probe/forms', within: 'main' },
  { path: '/admin/probe/access', within: 'main' },
  { path: '/admin/probe/access/new', within: 'main' },
  { path: '/admin/probe/paywall', within: 'main', folds: true },
  // Supporters: the list as the seed left it, and its filter bar with a list and a search on.
  { path: '/admin/probe/supporters', within: 'main' },
  { path: '/admin/probe/supporters?list=newsletter&status=pending&q=a', within: 'main' },
  // Welcome mails: the lists, and the form of a list without a series (MY-258 PR 2).
  { path: '/admin/probe/welcome-mails', within: 'main' },
  { path: '/admin/probe/welcome-mails/newsletter', within: 'main' },
  // The newsletter's environment: Editions with its menu open, a view, Lists,
  // Settings, and Subscribers with its filter on.
  { path: '/admin/probe/nieuwsbrief/edities', menu: true },
  { path: '/admin/probe/nieuwsbrief/edities?view=draft', within: 'main' },
  { path: '/admin/probe/nieuwsbrief/lijsten', within: 'main' },
  { path: '/admin/probe/nieuwsbrief/instellingen', within: 'main' },
  { path: '/admin/probe/nieuwsbrief/abonnees?list=newsletter&status=pending&q=a', within: 'main' },
  { path: '/admin/probe/connections', within: 'main', folds: true },
  { path: '/admin/probe/export', within: 'main', folds: true },
  // Visits: the seeded site has no connection, so the screen says why there is no number.
  { path: '/admin/probe/bezoek', within: 'main' },
  { path: '/admin/probe/status', within: 'main', folds: true },
  // The launch checklist with every fold open: a step's Adjust and a phase's steps that do not apply.
  { path: '/admin/probe/livegang', within: 'main', folds: true },
  { path: '/admin/probe/status/audit', within: 'main' },
  { path: '/admin/probe/meldingen', within: 'main' },
  { path: '/admin/probe/media/trash', within: 'main' },
  { path: '/admin/probe/media/video', within: 'main' },
  { path: '/admin/probe/media/create', within: 'main' },
  {
    path: `/admin/probe/media/video?recording=${EXAMPLE_IDS.video}&language=nl`,
    within: 'main',
  },
  // The seed holds one pattern, so a card with its rename fold and delete confirmation is measured.
  { path: '/admin/probe/patterns', within: 'main', folds: true },
  { path: '/admin/probe/content/trash', within: 'main' },
  { path: '/admin?all' },
  { path: '/admin/logout' },
  { path: '/admin/login' },
  { path: '/admin/voorkeuren' },
  { path: '/admin/probe/profiel', within: 'main' },
  { path: '/admin/probe/content?type=page' },
  // A filtered list: the filter bar with its clear link, and the count of what it found.
  { path: '/admin/probe/content?type=page&q=e&status=draft' },
  // An article list with every column, its two folds opened: more filters, and the columns.
  {
    path: '/admin/probe/content?type=article&q=e&status=draft&columns=status,author,section,tags,slug,created,updated',
    within: 'main',
    folds: true,
  },
  { path: '/admin/probe/content/new' },
  // Campaigns under Content: the list (empty or not, whatever ran before) and the start.
  { path: '/admin/probe/campaigns', within: 'main' },
  { path: '/admin/probe/campaigns/new', within: 'main' },
  // The announcement bar, their second tab: no bar yet, and the form of a new one.
  { path: '/admin/probe/announcements', within: 'main' },
  { path: '/admin/probe/announcements/new', within: 'main' },
  ...[
    'overview',
    'overview?view=list',
    'detail',
    'edit',
    'settings',
    'form',
    'panel',
    'states',
  ].map((pattern) => ({ path: `/admin/probe/_ui/${pattern}`, folds: true })),
];

/** Public routes of the probe site, measured anonymously in Dutch. */
export const PUBLIC_ROUTES: GateRoute[] = [
  { path: '/probe/campagne' },
  // The landing page's thank-you view: its share links are an action group (ADR 038 rule 8).
  { path: '/probe/campagne/thanks' },
  { path: '/probe/artikel' },
  { path: '/probe/people/e2e-auteur' },
  { path: '/probe/en/people/e2e-auteur' },
  { path: '/probe/sections/e2e-stad' },
  { path: '/probe/en/sections/e2e-stad' },
  { path: '/probe/podcasts' },
  { path: '/probe/podcasts/e2e-podcast' },
  { path: '/probe/en/podcasts/e2e-podcast' },
];

export const ADMIN_LOCALES = ['nl-NL', 'en-GB'] as const;
