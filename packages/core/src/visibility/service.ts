// The site's own switch between public and closed (ADR 047 rule 1). Closing always works; going
// public needs the hoster's right `public_site` and refuses like every switched-off feature. Going
// public is no launch gate (ADR 037 rule 6): no check stands between an administrator and it.
// Rejected: a field of `site.general` (content editors may not open a site, and the setting is
// read before a tenant context exists, where that document is not).

import { z } from 'zod';
import { entitled, requireEntitled } from '../entitlements/guards.js';
import type { TransactionContext } from '../ports.js';
import { defineUseCase } from '../registry.js';
import { SiteVisibility } from './model.js';
import './ports.js';

const SiteVisibilityView = z.object({
  visibility: SiteVisibility,
  /** The hoster's right to be public; without it the site is closed whatever the setting says. */
  allowed: z.boolean(),
  /** What a visitor meets: both layers together. */
  open: z.boolean(),
});
export type SiteVisibilityView = z.infer<typeof SiteVisibilityView>;

const view = (ctx: TransactionContext, visibility: SiteVisibility): SiteVisibilityView => {
  const allowed = entitled(ctx.principal, 'public_site');
  return { visibility, allowed, open: allowed && visibility === 'public' };
};

export const getSiteVisibility = defineUseCase({
  name: 'tenant.visibility.get',
  kind: 'query',
  description:
    'Read whether this site is public or closed. A closed site answers visitors with one fixed page; its team can still view it.',
  requires: 'tenant:admin',
  input: z.object({}).strict(),
  output: SiteVisibilityView,
  examples: [{ input: {} }],
  handler: async (ctx) => view(ctx, await ctx.siteVisibility.get()),
});

export const updateSiteVisibility = defineUseCase({
  name: 'tenant.visibility.update',
  kind: 'command',
  description:
    'Open this site to everyone (public) or close it to all but its team (closed). Going public needs the right public_site, which the host gives.',
  requires: 'tenant:admin',
  input: z.object({ visibility: SiteVisibility }).strict(),
  output: SiteVisibilityView,
  examples: [{ input: { visibility: 'closed' } }],
  async handler(ctx, { visibility }) {
    if (visibility === 'public') requireEntitled(ctx.principal, 'public_site');
    await ctx.siteVisibility.set(visibility, ctx.clock.now());
    return view(ctx, visibility);
  },
});
