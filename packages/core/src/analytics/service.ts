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
import { isOwnSite, measuredSite, sameSite } from './own-site.js';

const version = z.number().int().nonnegative();

/**
 * The setting with what an operator needs to judge it: whether it counts at all, the site's
 * primary hostname and whether the configured Plausible site still matches it. A hostname change
 * never rewrites the setting. `counting` is false when measurement is off or the name is no longer
 * a hostname of this site (own-site.ts); `hostnameMismatch` alone means an own hostname that is
 * not the primary one, which counts and may need correcting.
 */
const SettingsState = z.object({
  version,
  value: AnalyticsSettings,
  counting: z.boolean(),
  primaryHostname: z.string().nullable(),
  hostnameMismatch: z.boolean(),
});

export const getAnalyticsSettings = defineUseCase({
  name: 'analytics.settings.get',
  kind: 'query',
  description:
    "Read this site's measurement setting: the Plausible site its counts go to (null: none), whether anything is counted now, whether the name still matches the primary hostname, and whether acts keep how the visitor arrived (`arrivals`).",
  requires: 'tenant:admin',
  input: z.object({}).strict(),
  output: SettingsState,
  examples: [{ input: {} }],
  handler: async (ctx) => {
    const [state, hostnames] = await Promise.all([
      ctx.analyticsSettings.get(),
      ctx.hostnames.list(),
    ]);
    const domain = state.value.plausibleDomain;
    const hostname = hostnames.find((h) => h.primary)?.hostname ?? null;
    return {
      ...state,
      counting: domain !== null && isOwnSite(domain, hostnames),
      primaryHostname: hostname,
      hostnameMismatch: domain !== null && hostname !== null && !sameSite(domain, hostname),
    };
  },
});

export const updateAnalyticsSettings = defineUseCase({
  name: 'analytics.settings.update',
  kind: 'command',
  description:
    'Set or clear the Plausible site this site counts pageviews of its published public pages to, at a known version. The name must be a hostname of this site, its platform address or a verified custom domain, with or without `www.`; null stops counting from the next request on and does not erase what Plausible already holds. `arrivals` switches on that a submission, signature or gift keeps the class of how the visitor reached the page (`campaign.arrival.get`), and that a counted pageview reports that class (`analytics.visit.get`); switching it off keeps what was stored.',
  requires: 'tenant:admin',
  input: z.object({ baseVersion: version, settings: AnalyticsSettings }).strict(),
  output: z.object({ version, value: AnalyticsSettings }),
  examples: [
    // Off first: it is valid on every site, while a name is refused on a site that does not own it.
    { input: { baseVersion: 0, settings: DEFAULT_ANALYTICS } },
    { input: { baseVersion: 1, settings: { plausibleDomain: 'example.org', arrivals: true } } },
  ],
  handler: async (ctx, { baseVersion, settings }) => {
    const domain = settings.plausibleDomain;
    if (domain !== null && !isOwnSite(domain, await ctx.hostnames.list()))
      throw new UseCaseError(
        'invalid_input',
        'the Plausible site must be a hostname of this site: its platform address or a verified domain',
        [{ path: 'settings.plausibleDomain', message: 'analytics.domain.not-own' }]
      );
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
