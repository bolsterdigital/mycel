// What the hoster reads back about a site's examples: how far they are, the addresses a welcome
// mail needs, which first steps the team took and when, and when somebody first made something of
// them. Read in the site's own transaction,
// like the usage the hoster reads (ADR 011 rule 1); a function and no use case, because the hoster
// acts under no membership (operators/open-invitations.ts says why).
//
// The addresses go out whole, so the hoster's own software knows no route of this admin.
// `touched_at` is one moment out of the audit log: never who it was or what they changed, which is
// the site's own business. It reaches back as far as that log does (`AUDIT_RETENTION_DAYS`).
// Rejected: a mark on `site_starter` that the first change sets (one more write or read in the path
// of every command on every site, for one answer to one reader), and the revisions of the examples
// (they know pages; a logo, a menu or a colour would not count).

import type { AuditActorKind } from '../audit/model.js';
import '../audit/ports.js';
import { resumeBulk, withdrawBulk } from '../content/bulk/execution.js';
import type { ContentType } from '../content/model.js';
import type { ItemRecord } from '../content/ports.js';
import '../content/ports.js';
import type { TransactionContext } from '../ports.js';
import { hosterKeys } from '../operators/hoster-keys.js';
import type { Capability } from '../principal.js';
import type { UseCaseRegistry } from '../registry.js';
import type { TenantInfo } from '../tenants/ports.js';
import { siteAdminUrl, siteUrl } from '../tenants/url.js';
import { iso } from '../util/date.js';
import { SITE_PASS_PATH } from '../visibility/pass.js';
import { starterCopy } from './copy.js';
import type { FirstStep, SitePack, StarterRecord, StarterState } from './model.js';
import './ports.js';
import { keepFirstSteps } from './steps.js';

export interface StarterLinks {
  /** Lets the team in on a closed site, after the login; an open site shows its home page. */
  site: string;
  /** The edit screens of the example petition and of an example article, while those are there. */
  petition?: string;
  news?: string;
  /** Where the logo goes in; the colours are the entry above it in the same menu. */
  branding: string;
  team: string;
}

export interface StarterStanding {
  pack: SitePack;
  state: StarterState;
  /** From the moment the examples are there. */
  links?: StarterLinks;
  /**
   * Beside the links: every first step this site has, with when it was first found done, or null.
   * Reading keeps the moments, so what was done stays done here too.
   */
  steps?: Partial<Record<FirstStep, string | null>>;
  /**
   * When somebody first changed the site, by hand or with a key of their own; null while nobody
   * did. What a key of the hoster does is not somebody.
   */
  touched_at: string | null;
}

/** People, and what they gave a key to; the hoster's keys are left out by id. The starter is `system`, a signature `anonymous`. */
const SOMEBODY: readonly AuditActorKind[] = ['operator', 'api-key', 'agent'];

/** The rights to change the site itself, as against who works on it or what it is joined to. */
const SITE_RIGHTS: ReadonlySet<Capability> = new Set([
  'content:write',
  'content:publish',
  'media:write',
]);

/** They ask `content:read` and check the right to write for each page. */
const BULK_STEPS: ReadonlySet<string> = new Set([resumeBulk.name, withdrawBulk.name]);

/** The commands that change a site: its pages, menus, look, forms, campaigns and files. */
export const siteChanges = (registry: UseCaseRegistry): string[] =>
  registry
    .list()
    .filter((u) => u.kind === 'command' && (SITE_RIGHTS.has(u.requires) || BULK_STEPS.has(u.name)))
    .map((u) => u.name);

async function linksOf(
  ctx: TransactionContext,
  slug: string,
  { pack, locale }: StarterRecord,
  itsPetition: ItemRecord | null
): Promise<StarterLinks> {
  const admin = (path: string) => `${siteAdminUrl(ctx.platform, slug)}${path}`;
  /** The edit screen of the first of these addresses that still has its page. */
  const editing = async (type: ContentType, addresses: (string | undefined)[]) => {
    for (const address of addresses) {
      const item = address ? await ctx.content.findBySlug(type, address) : null;
      if (item) return admin(`/content/${item.id}`);
    }
    return null;
  };
  /** A hoster's software chooses its own addresses, so there what the pages are has to say it. */
  const built = async () => ({
    petition: itsPetition && admin(`/content/${itsPetition.id}`),
    news: (await ctx.starter.examples())
      .filter(({ type }) => type === 'article')
      .map(({ id }) => admin(`/content/${id}`))[0],
  });
  const slugs = starterCopy(locale)?.slugs;
  const { petition, news } =
    pack === 'hoster'
      ? await built()
      : {
          petition: await editing('page', [slugs?.petition]),
          news: await editing('article', [slugs?.firstArticle, slugs?.secondArticle]),
        };
  const primaryHostname = (await ctx.hostnames.primary())?.hostname ?? null;
  return {
    site: siteUrl({ slug, primaryHostname }, ctx.platform, SITE_PASS_PATH),
    ...(petition && { petition }),
    ...(news && { news }),
    branding: admin('/site?section=brand'),
    team: admin('/leden'),
  };
}

/** Null for a site that did not come filled. `changes` is `siteChanges` of the registry. */
export async function starterStanding(
  ctx: TransactionContext,
  { slug }: Pick<TenantInfo, 'slug'>,
  changes: readonly string[]
): Promise<StarterStanding | null> {
  const row = await ctx.starter.get();
  if (!row) return null;
  const touched = await ctx.audit.firstSuccess({
    actorKinds: SOMEBODY,
    operations: changes,
    notBy: (await hosterKeys(ctx)).map(({ id }) => id),
  });
  const answer = { pack: row.pack, state: row.state };
  if (row.state !== 'placed') return { ...answer, touched_at: iso(touched) };
  const { steps, petition } = await keepFirstSteps(ctx, row);
  return {
    ...answer,
    links: await linksOf(ctx, slug, row, petition),
    steps: Object.fromEntries(steps.map(({ step, keptAt }) => [step, iso(keptAt)])),
    touched_at: iso(touched),
  };
}
