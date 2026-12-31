// The first steps on a site that came filled (docs/reference/starter.md § First steps): what a team
// does to make it its own. Nobody ticks one off. Each follows from the site itself, and the moment
// it was first found done is kept on the site's starter row, because what it follows from can go
// again: a view pass after twelve hours, a signature, a colleague, a logo. What was done stays done.
//
// The moments are kept by whoever looks: the dashboard, through `tenant.first_step.complete`, and
// the hoster's software (`standing.ts`). So a moment is at most one look later than what it is
// about, which is precise enough to see where people stop. Only the view pass keeps its own
// (`visibility/pass.ts`), because a day later nothing is left of it to find.
//
// Rejected: a mark in every write that can finish a step (six modules that would have to know this
// one, and "nothing is left to clear" is a state no single write sees), the outbox (a page, a logo
// and a colour publish no event), and the audit log (it knows that a brand file changed, not
// whether that was the logo, it has no row for a pass, and it is not kept for ever).

import { z } from 'zod';
import type { Campaign } from '../campaigns/model.js';
import '../campaigns/ports.js';
import type { ItemRecord } from '../content/ports.js';
import { notFound } from '../errors.js';
import { hosterKeys } from '../operators/hoster-keys.js';
import '../operators/ports.js';
import type { TransactionContext } from '../ports.js';
import { can, type Capability } from '../principal.js';
import { defineUseCase } from '../registry.js';
import '../theme/ports.js';
import { iso } from '../util/date.js';
import { Uuid } from '../util/ids.js';
import { siteIsOpen } from '../visibility/model.js';
import '../visibility/ports.js';
import { goingExamples, plannedClearing } from './examples.js';
import { FirstStep, type SitePack, type StarterRecord } from './model.js';
import './ports.js';
import { TOPIC_LOOKS } from './topics/index.js';

export interface StepStanding {
  step: FirstStep;
  done: boolean;
  /** Null while it is not done, and for one that was only just found done. */
  keptAt: Date | null;
}

interface Standing {
  steps: StepStanding[];
  /** The page of the petition the site came with, while it is not in the trash. */
  petition: ItemRecord | null;
}

/** Far more petitions than a new site has. */
const PETITIONS = 100;

/**
 * The petition the site came with, whatever its address is by now. The examples only go into an
 * empty site and a campaign is never deleted, so it is the one from before the site was settled. A
 * hoster's software may take several keys to fill a site, so there it is the first one from
 * before the last of those ended.
 */
async function packPetition(
  ctx: TransactionContext,
  { pack, settledAt }: { pack: SitePack; settledAt: Date }
): Promise<{ campaign: Campaign; page: ItemRecord | null } | null> {
  const ends =
    pack === 'hoster'
      ? (await hosterKeys(ctx)).map((key) => +new Date(key.revokedAt ?? key.expiresAt!))
      : [];
  const until = Math.max(+settledAt, ...ends);
  for (const archived of [false, true]) {
    const campaign = (await ctx.campaigns.list({ kind: 'petition', archived }, 0, PETITIONS))
      .filter((petition) => +new Date(petition.createdAt) <= until)
      .at(-1);
    if (campaign) return { campaign, page: await ctx.content.get(campaign.landingItemId) };
  }
  return null;
}

const mainColour = (theme: { palettes: { light: { primary: { background: string } } } }) =>
  theme.palettes.light.primary.background.toLowerCase();

/** The steps of this site as they stand; none for a site that did not come filled. */
export async function firstSteps(
  ctx: TransactionContext,
  row: StarterRecord | null
): Promise<Standing> {
  if (row?.state !== 'placed' || !row.settledAt) return { steps: [], petition: null };
  const petition = await packPetition(ctx, { pack: row.pack, settledAt: row.settledAt });
  const page = petition?.page ?? null;
  const running = page !== null && !petition?.campaign.archivedAt;
  let clearing: ReturnType<typeof plannedClearing> | undefined;
  const examples = () => (clearing ??= plannedClearing(ctx));

  // Null for what is no step on this site (any more): a petition that was cleared away unused, or a
  // look past the door of a site everybody can enter. Calling that done would count what nobody did.
  const derive: Record<FirstStep, () => Promise<boolean | null>> = {
    view: async () => {
      const visibility = await ctx.siteVisibility.get();
      return siteIsOpen({ entitlements: ctx.principal.entitlements, visibility }) ? null : false;
    },
    branding: async () => {
      // Colours the hoster's software chose were chosen for this organisation; ours are a topic's.
      if (row.topic) {
        const { value } = await ctx.siteSettings.theme();
        if (mainColour(value) === mainColour(TOPIC_LOOKS[row.topic].theme)) return false;
      }
      return (await ctx.brandAssets.describe('logo')).asset !== null;
    },
    petition: async () => {
      if (page && (await examples()).examples.every(({ id }) => id !== page.id)) return true;
      return running ? false : null;
    },
    signature: async () => {
      const id = petition?.campaign.id;
      if (id && (await ctx.campaigns.activeCounts([id])).get(id)) return true;
      return running ? false : null;
    },
    // An open invitation is a member already.
    team: async () => (await ctx.members.list()).length > 1,
    // Not "no examples are left": one that a page of their own leads to stays for good.
    examples: async () => goingExamples(await examples()).length === 0,
  };

  const steps: StepStanding[] = [];
  for (const step of FirstStep.options) {
    const keptAt = row.steps[step] ?? null;
    const done = keptAt ? true : await derive[step]();
    if (done !== null) steps.push({ step, done, keptAt });
  }
  return { steps, petition: page };
}

/** The same steps, once those that were only just found done have their moment too. */
export async function keepFirstSteps(
  ctx: TransactionContext,
  row: StarterRecord | null
): Promise<Standing & { found: FirstStep[] }> {
  const { steps, petition } = await firstSteps(ctx, row);
  const found = steps.filter(({ done, keptAt }) => done && !keptAt).map(({ step }) => step);
  if (!found.length) return { steps, petition, found };
  const moments = await ctx.starter.keepSteps(found, ctx.clock.now());
  const kept = steps.map((s) => ({ ...s, keptAt: moments[s.step] ?? null }));
  return { steps: kept, petition, found };
}

/** What a member needs for a step: nobody is sent to a screen that turns them away. */
const NEEDS: Readonly<Record<FirstStep, readonly Capability[]>> = {
  view: [],
  branding: ['content:write'],
  petition: ['content:write'],
  signature: [],
  team: ['tenant:admin'],
  examples: ['content:write', 'content:publish'],
};

const operatorOf = ({ principal }: TransactionContext): string | null =>
  principal.actor.kind === 'operator' ? principal.actor.operatorId : null;

export const listFirstSteps = defineUseCase({
  name: 'tenant.first_step.list',
  kind: 'query',
  description:
    'List the first steps on a site that came filled with examples, in order, as far as you may do them: `view` the closed site, put in the logo and the main colour (`branding`), make the example `petition` your own, get a first confirmed `signature` on it, have a second member or an open invitation (`team`), and clear the `examples`. Each is derived from the site and stays done once it was. Empty for a site without examples, and while you have put the steps away (`hidden`).',
  requires: 'content:read',
  input: z.object({}).strict(),
  output: z.object({
    hidden: z.boolean(),
    steps: z.array(
      z.object({
        step: FirstStep,
        done: z.boolean(),
        /** Null too for a step that is done and that `tenant.first_step.complete` has not seen. */
        doneAt: z.string().datetime().nullable(),
        /** The page that `petition` and `signature` are about, while it is not in the trash. */
        itemId: Uuid.nullable(),
      })
    ),
  }),
  examples: [{ input: {} }],
  async handler(ctx) {
    const operatorId = operatorOf(ctx);
    if (operatorId && (await ctx.starter.stepsHidden(operatorId)))
      return { hidden: true, steps: [] };
    const { steps, petition } = await firstSteps(ctx, await ctx.starter.get());
    return {
      hidden: false,
      steps: steps
        .filter(({ step }) => NEEDS[step].every((needed) => can(ctx.principal, needed)))
        .map(({ step, done, keptAt }) => ({
          step,
          done,
          doneAt: iso(keptAt),
          itemId: step === 'petition' || step === 'signature' ? (petition?.id ?? null) : null,
        })),
    };
  },
});

export const completeFirstSteps = defineUseCase({
  name: 'tenant.first_step.complete',
  kind: 'command',
  description:
    'Keep now as the moment for every first step that is done and has none yet, and say which those are. It ticks nothing off: a step is done when the site says so.',
  requires: 'content:read',
  input: z.object({}).strict(),
  output: z.object({ steps: z.array(FirstStep) }),
  examples: [{ input: {} }],
  async handler(ctx) {
    return { steps: (await keepFirstSteps(ctx, await ctx.starter.get())).found };
  },
});

export const updateFirstSteps = defineUseCase({
  name: 'tenant.first_step.update',
  kind: 'command',
  description:
    'Put the first steps away on your own dashboard, or bring them back; it changes nothing for other members.',
  requires: 'content:read',
  actors: ['operator'],
  input: z.object({ hidden: z.boolean() }).strict(),
  output: z.object({ hidden: z.boolean() }),
  examples: [{ input: { hidden: true } }],
  async handler(ctx, { hidden }) {
    const operatorId = operatorOf(ctx);
    if (!operatorId || !(await ctx.starter.hideSteps(operatorId, hidden)))
      throw notFound('membership', 'this operator');
    return { hidden };
  },
});
