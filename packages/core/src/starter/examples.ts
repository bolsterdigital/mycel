// The examples a site still has, and putting them away in one go (docs/reference/starter.md).
//
// Nothing marks an example. Who sent a revision is kept with it, so an example is an item of which
// the starter, or a key of the hoster (operators/hoster-keys.ts), sent every revision; one save by
// a person, a key they made or an agent and it is the site's own. `content.example.list` says which there are and what deleting them does to each, so a
// screen shows first; `content.example.delete` does exactly that to the ones the caller saw.
//
// They go as one set, because `content.item.delete` refuses what a menu, another item or a running
// campaign leads to, and the examples lead to each other. What one leads to that stays, stays
// with it. So first the menu lines go that lead
// there, then what does on the home page (`home.ts`), then the petition closes; after that each
// item goes to the trash with everything that use case checks. Nothing of the
// organisation's own is changed for it: an example that their page, menu or announcement still
// needs stays, and says why. The home page always stays.
//
// Rejected: a mark on the item (a second truth beside who wrote it, which every front that saves
// would have to take off), a home page without anything (a site that opens on nothing), and
// deleting the petition's form (no use case does; it holds what people sent in).

import { z } from 'zod';
import '../announcements/ports.js';
import {
  archiveCampaign,
  closeCampaign,
  createCampaign,
  openCampaign,
  updateCampaign,
} from '../campaigns/service.js';
import type { Campaign } from '../campaigns/model.js';
import '../campaigns/ports.js';
import type { ItemRecord } from '../content/ports.js';
import { referrers, trashItem } from '../content/trash/service.js';
import { UseCaseError } from '../errors.js';
import '../forms/ports.js';
import { localized } from '../i18n/locale.js';
import { hangsUnder, withoutTargets, type NavigationDocument } from '../navigation/model.js';
import '../navigation/ports.js';
import { hosterKeys } from '../operators/hoster-keys.js';
import type { AuditActorKind } from '../audit/model.js';
import '../audit/ports.js';
import type { TransactionContext } from '../ports.js';
import { defineUseCase } from '../registry.js';
import { Uuid, exampleId } from '../util/ids.js';
import { clearHome } from './home.js';
import { StarterExample } from './model.js';
import './ports.js';

/** Far more than a new site has. */
const MAX_EXAMPLES = 100;
/** How many pages a reason names. */
const NAMED = 3;

/** The site's home page: the page with this address. */
const HOME = { type: 'page', slug: 'index' } as const;

const Stays = z.object({
  /**
   * `home`: a site keeps its home page. `linked`: a page or article of the site's own, or an
   * example that stays, leads to it or shows its petition. `campaign`: someone changed the petition itself, such as its goal.
   * `menu`: other lines hang under it in a menu. `announcement`: a bar that is on leads to it.
   */
  reason: z.enum(['home', 'linked', 'campaign', 'menu', 'announcement']),
  /** The first pages and articles that lead to it, for `linked`. */
  by: z.array(StarterExample),
});
type Stays = z.infer<typeof Stays>;

const Example = StarterExample.extend({
  /** Why deleting the examples leaves it; null when it goes to the trash. */
  stays: Stays.nullable(),
  /**
   * The petition on a page that goes: it closes for good. Its form stays, with what people sent
   * in, because a form cannot be deleted; null for a petition without one.
   */
  petition: z
    .object({ formId: Uuid.nullable(), formName: localized(z.string()).nullable() })
    .nullable(),
});

interface Clearing {
  examples: (StarterExample & { stays: Stays | null })[];
  /** The campaigns of the pages that go: they close and are archived. */
  campaigns: Campaign[];
  /** The home page, while it is still an example. */
  home: ItemRecord | null;
}

const asExample = ({ id, type, slug, title, defaultLocale }: ItemRecord): StarterExample => ({
  id,
  type,
  slug,
  title,
  defaultLocale,
});

/** The latest navigation and the published ones. */
async function navigations(ctx: TransactionContext): Promise<NavigationDocument[]> {
  const head = await ctx.navigation.head();
  const ids = head ? [head.latestRevisionId, ...head.publication.map((p) => p.revisionId)] : [];
  const revisions = await Promise.all([...new Set(ids)].map((id) => ctx.navigation.revision(id)));
  return revisions.flatMap((revision) => (revision ? [revision.document] : []));
}

/**
 * The items that the button in a page's header leads to, in its latest and its live revision.
 * Read from the home page alone, which is where the starter puts one: no reference is kept of
 * this button (ADR 025 rule 3), so `referrers` does not know it.
 */
async function headerTargets(ctx: TransactionContext, page: ItemRecord): Promise<Set<string>> {
  const live = page.publication.flatMap((p) => p.publishedRevisionId ?? []);
  const targets = new Set<string>();
  for (const id of new Set([page.latestRevisionId, ...live])) {
    const doc = (await ctx.content.revision(page.id, id))?.document;
    const target = doc?.type === 'page' ? doc.presentation?.action?.target : undefined;
    if (target?.kind === 'item') targets.add(target.itemId);
  }
  return targets;
}

/** People, and what they gave a key to. */
const SOMEBODY: readonly AuditActorKind[] = ['operator', 'api-key', 'agent'];
const CAMPAIGN_CHANGES = [
  createCampaign,
  updateCampaign,
  openCampaign,
  closeCampaign,
  archiveCampaign,
].map((command) => command.name);

/**
 * Whether somebody set the campaign itself after the starter was done. A campaign does not say who
 * changed it, and a hoster's key may have, so then the audit log does. Closing is for good: when
 * the log no longer reaches that far back, the campaign counts as somebody's.
 */
async function setBySomebody(
  ctx: TransactionContext,
  { id, updatedAt }: Campaign,
  settledAt: Date | null,
  keys: readonly string[]
): Promise<boolean> {
  if (settledAt && new Date(updatedAt) <= settledAt) return false;
  const first = (who: { by: readonly string[] } | { notBy: readonly string[] }) =>
    ctx.audit.firstSuccess({
      ...{ actorKinds: SOMEBODY, operations: CAMPAIGN_CHANGES, subjectId: id },
      ...who,
    });
  return !(await first({ by: keys })) || (await first({ notBy: keys })) !== null;
}

/** What deleting the examples does, as the site stands now. */
export async function plannedClearing(ctx: TransactionContext): Promise<Clearing> {
  const examples = await ctx.starter.examples();
  if (!examples.length) return { examples: [], campaigns: [], home: null };

  const row = await ctx.starter.get();
  const settledAt = row?.pack === 'hoster' ? null : (row?.settledAt ?? null);
  const keys = (await hosterKeys(ctx)).map(({ id }) => id);
  const home = await ctx.content.findBySlug(HOME.type, HOME.slug);
  const ownHome = home && !examples.some((e) => e.id === home.id) ? home : null;
  const buttons = ownHome ? await headerTargets(ctx, ownHome) : new Set<string>();
  const campaigns = await ctx.campaigns.byLandingItems(examples.map((e) => e.id));
  const menus = await navigations(ctx);
  const bars = (await ctx.announcements.running(ctx.clock.now())).flatMap((bar) =>
    bar.target.kind === 'content' ? [bar.target.itemId] : []
  );
  const isExample = new Set(examples.map((e) => e.id));
  const held = new Map<string, { linking: ItemRecord[]; set: boolean }>();
  for (const { id } of examples) {
    const campaign = campaigns.get(id);
    const linking = [
      ...(ownHome && buttons.has(id) ? [ownHome] : []),
      ...(await referrers(ctx, { type: 'item', id })),
      ...(campaign ? await referrers(ctx, { type: 'campaign', id: campaign.id }) : []),
      // The home page that is still an example gives way instead.
    ].filter((item) => item.id !== id && (item.id !== home?.id || ownHome));
    const set =
      !!campaign && !campaign.archivedAt && (await setBySomebody(ctx, campaign, settledAt, keys));
    held.set(id, { linking: [...new Map(linking.map((i) => [i.id, i])).values()], set });
  }

  /** Why this one stays when those in `leaving` go. */
  const staysFor = (id: string, leaving: ReadonlySet<string>): Stays | null => {
    if (id === home?.id) return { reason: 'home', by: [] };
    const { linking, set } = held.get(id)!;
    const linked = (items: ItemRecord[]): Stays | null =>
      items.length ? { reason: 'linked', by: items.slice(0, NAMED).map(asExample) } : null;
    const own = linked(linking.filter((item) => !isExample.has(item.id)));
    if (own) return own;
    if (set) return { reason: 'campaign', by: [] };
    if (menus.some((menu) => hangsUnder(menu, id, leaving))) return { reason: 'menu', by: [] };
    if (bars.includes(id)) return { reason: 'announcement', by: [] };
    // Last, because two that lead to each other would only name each other.
    return linked(linking.filter((item) => !leaving.has(item.id)));
  };
  // One that stays keeps what it leads to, and that again, until nothing more has to stay.
  let leaving: ReadonlySet<string> = isExample;
  for (let before = Infinity; leaving.size < before;) {
    before = leaving.size;
    leaving = new Set([...leaving].filter((id) => !staysFor(id, leaving)));
  }

  const proposed = examples.map((e) => ({ ...e, stays: staysFor(e.id, leaving) }));
  return {
    examples: proposed,
    campaigns: proposed.flatMap(({ id, stays }) => {
      const campaign = stays ? undefined : campaigns.get(id);
      return campaign && !campaign.archivedAt ? [campaign] : [];
    }),
    home: ownHome ? null : home,
  };
}

/** The examples that go. */
export const goingExamples = ({ examples }: Clearing): string[] =>
  examples.filter((e) => !e.stays).map((e) => e.id);

/** Take the lines that lead to `gone` out of the menus, live and in the draft. */
async function clearMenus(ctx: TransactionContext, gone: ReadonlySet<string>): Promise<void> {
  const head = await ctx.navigation.head();
  if (!head) return;
  const older = new Set(head.publication.map((p) => p.revisionId));
  older.delete(head.latestRevisionId);
  // The latest last: it is the draft someone may be working on, and a new revision is the latest.
  let stored = false;
  for (const id of [...older, head.latestRevisionId]) {
    const revision = await ctx.navigation.revision(id);
    if (!revision) continue;
    const document = withoutTargets(revision.document, gone);
    const changed = document !== revision.document;
    if (!changed && !(stored && id === head.latestRevisionId)) continue;
    const next = ctx.ids.next();
    const createdAt = ctx.clock.now();
    await ctx.navigation.insertRevision({
      id: next,
      document,
      baseRevisionId: id,
      merged: false,
      restoredFrom: null,
      createdAt,
    });
    stored = true;
    for (const { locale, revisionId } of head.publication)
      if (changed && revisionId === id) await ctx.navigation.publish(locale, next, createdAt);
  }
}

export const listExamples = defineUseCase({
  name: 'content.example.list',
  kind: 'query',
  description:
    'List the pages and articles that are still examples: the ones this site started with, or that came from a key of the hoster, and nobody has changed since; saving one makes it the site’s own. Each says what content.example.delete would do to it now: trash it, or leave it and why.',
  requires: 'content:read',
  input: z.object({}).strict(),
  output: z.object({ examples: z.array(Example) }),
  examples: [{ input: {} }],
  async handler(ctx) {
    const { examples, campaigns } = await plannedClearing(ctx);
    const petitionOn = async (itemId: string) => {
      const campaign = campaigns.find((c) => c.landingItemId === itemId);
      if (!campaign) return null;
      const form = campaign.formId ? await ctx.forms.findById(campaign.formId) : null;
      return { formId: campaign.formId, formName: form?.name ?? null };
    };
    const proposed = [];
    for (const example of examples)
      proposed.push({ ...example, petition: await petitionOn(example.id) });
    return { examples: proposed };
  },
});

export const deleteExamples = defineUseCase({
  name: 'content.example.delete',
  kind: 'command',
  description:
    'Move the untouched examples to the trash in one go: the menu lines and the parts of the home page that lead to them go too, and a petition among them closes and is archived for good. `itemIds` are exactly the examples that content.example.list says would go; if that changed since, nothing happens. The home page always stays.',
  requires: 'content:publish',
  alsoRequires: ['content:write'],
  effect: 'publish',
  input: z.object({ itemIds: z.array(Uuid).min(1).max(MAX_EXAMPLES) }).strict(),
  output: z.object({ itemIds: z.array(Uuid) }),
  examples: [{ input: { itemIds: [exampleId(0x1)] } }],
  async handler(ctx, { itemIds }) {
    // Navigation before content, as `content.item.delete` has it (ADR 036 rule 9); then the pages
    // themselves, the home page too, so that nobody's save falls between looking and doing.
    await ctx.navigation.lock('exclusive');
    const home = await ctx.content.findBySlug(HOME.type, HOME.slug);
    for (const id of [...new Set([...itemIds, ...(home ? [home.id] : [])])].sort())
      await ctx.content.lock(id);
    const plan = await plannedClearing(ctx);
    const gone = new Set(goingExamples(plan));
    if (gone.size !== new Set(itemIds).size || !itemIds.every((id) => gone.has(id)))
      throw new UseCaseError('conflict', 'these are not the examples that would go now', [
        { path: 'itemIds', message: 'content.example.changed' },
      ]);
    await clearMenus(ctx, gone);
    if (plan.home) await clearHome(ctx, plan.home, gone, new Set(plan.campaigns.map((c) => c.id)));
    for (const { id, updatedAt } of plan.campaigns)
      await archiveCampaign.handler(ctx, { campaignId: id, baseUpdatedAt: updatedAt });
    for (const itemId of gone) await trashItem(ctx, itemId, gone);
    return { itemIds: [...gone] };
  },
});
