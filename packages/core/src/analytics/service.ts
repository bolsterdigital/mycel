// The tenant opt-in for measurement (docs/reference/analytics.md). Setting and reading the full setting is a site
// administrator's decision (`tenant:admin`): it decides what a third party learns about the
// site's visitors, which no editor capability covers. The public site gets one narrow read that
// returns the identifier and nothing else, so a later field on the setting cannot leak through it.
// Rejected: a `site.analytics.*` pair (the module owns its setting and its pageview decision, like
// `assist.settings`), and folding the identifier into `site.general` (written with
// `content:write`, so an editor could switch a tracker on).

import { z } from 'zod';
import { defineUseCase } from '../registry.js';
import { UseCaseError } from '../errors.js';
import '../tenants/ports.js';
import './ports.js';
import { AnalyticsSettings, DEFAULT_ANALYTICS, PlausibleDomain } from './model.js';
import { measuredSite } from './own-site.js';

const version = z.number().int().nonnegative();

/**
 * The setting with what an administrator needs to judge it. `site` is the name the host connected
 * in the counter, null without a connection; no use case changes it. `counting` is false when
 * measurement is off, the site is not connected, or that name is no longer a hostname of this site.
 */
const SettingsState = z.object({
  version,
  value: AnalyticsSettings,
  site: z.string().nullable(),
  counting: z.boolean(),
});

export const getAnalyticsSettings = defineUseCase({
  name: 'analytics.settings.get',
  kind: 'query',
  description:
    "Read this site's measurement setting: whether it counts visits (`visits`), under which name the host connected it to the visit counter (`site`, null: not connected), whether anything is counted now (`counting`), and whether acts keep how the visitor arrived (`arrivals`).",
  requires: 'tenant:admin',
  input: z.object({}).strict(),
  output: SettingsState,
  examples: [{ input: {} }],
  handler: async (ctx) => ({
    ...(await ctx.analyticsSettings.get()),
    site: await ctx.visits.site(),
    counting: (await measuredSite(ctx)) !== null,
  }),
});

export const updateAnalyticsSettings = defineUseCase({
  name: 'analytics.settings.update',
  kind: 'command',
  description:
    'Switch the counting of pageviews of the published public pages on or off (`visits`), at a known version. They count under the name the host connected; on without a connection counts nothing until there is one. Off stops from the next request on and does not erase what the counter already holds. `arrivals` switches on that a submission, signature or gift keeps the class of how the visitor reached the page (`campaign.arrival.get`), and that a counted pageview reports that class (`analytics.visit.get`); switching it off keeps what was stored.',
  requires: 'tenant:admin',
  input: z.object({ baseVersion: version, settings: AnalyticsSettings }).strict(),
  output: z.object({ version, value: AnalyticsSettings }),
  examples: [
    { input: { baseVersion: 0, settings: DEFAULT_ANALYTICS } },
    { input: { baseVersion: 1, settings: { visits: true, arrivals: true } } },
  ],
  handler: async (ctx, { baseVersion, settings }) => {
    const next = await ctx.analyticsSettings.update(baseVersion, settings);
    if (next === null) throw new UseCaseError('conflict', 'analytics.settings.conflict');
    return { version: next, value: settings };
  },
});

/**
 * The public site's read: the identifier when this site counts, null otherwise (`measuredSite`), and
 * whether its pageviews report a class (ADR 044 rule 8). The script gate and nothing else needs it; it is readable with `content:read` because the identifier is
 * in every counted page anyway.
 */
export const getAnalyticsTracker = defineUseCase({
  name: 'analytics.tracker.get',
  kind: 'query',
  description:
    'Read the Plausible site this public site counts pageviews to, or null when measurement is off, and whether a pageview says how the visitor arrived.',
  requires: 'content:read',
  input: z.object({}).strict(),
  output: z.object({ plausibleDomain: PlausibleDomain.nullable(), arrivals: z.boolean() }).strict(),
  examples: [{ input: {} }],
  handler: async (ctx) => {
    const plausibleDomain = await measuredSite(ctx);
    if (plausibleDomain === null) return { plausibleDomain, arrivals: false };
    return { plausibleDomain, arrivals: (await ctx.analyticsSettings.get()).value.arrivals };
  },
});
