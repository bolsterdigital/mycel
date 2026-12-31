// A plan is authorised again under the item lock when it runs (ADR 043). The job only
// carries its identity; withdrawing or replacing it makes an older job a no-op. The actual
// send takes the same path as an immediate send, with the latest revision and current grants.
import { z } from 'zod';
import { notFound, UseCaseError } from '../errors.js';
import { active, requireEntitled } from '../entitlements/guards.js';
import { jobKey, type JobPayload } from '../jobs/types.js';
import type { JobOutcome } from '../jobs/ports.js';
import type { TransactionContext } from '../ports.js';
import { can, grants, storedActor, type Capability } from '../principal.js';
import { defineUseCase } from '../registry.js';
import { exampleId } from '../util/ids.js';
import { requireBulkSender } from './domain/service.js';
import { editionLocale, sendEditionNow, SendEditionInput } from './edition.js';
import type { EditionSchedule, EditionScheduleFailure } from './ports.js';

const HOUR = 60 * 60 * 1000;
const target = z.object({ itemId: z.string().guid() }).strict();
const example = {
  itemId: exampleId(1),
  locales: ['nl'],
  site: { name: 'Probe', url: 'https://probe.example.org', defaultLocale: 'nl' },
};
const refusal = (
  issue: string,
  message: string,
  code: 'conflict' | 'forbidden' | 'invalid_input' = 'conflict'
) => new UseCaseError(code, message, [{ path: '', message: `mailing.edition.${issue}` }]);

async function draft(ctx: TransactionContext, itemId: string) {
  const item = await ctx.content.lock(itemId);
  if (!item || item.profile !== 'edition') throw notFound('newsletter edition');
  if ((await ctx.mailEditions.forItem(itemId)).length)
    throw refusal('already-sent', 'duplicate the edition to send again');
  return item;
}

export const scheduleEdition = defineUseCase({
  name: 'mailing.edition.schedule',
  kind: 'command',
  description:
    'Plan an unsent newsletter edition for a future instant. The latest saved revision is sent if the planner still holds mailing:send and content:publish then.',
  requires: 'mailing:send',
  effect: 'send',
  actors: ['operator', 'api-key', 'agent'],
  input: SendEditionInput.omit({ expectedRevisionId: true })
    .extend({ at: z.string().datetime({ offset: true }) })
    .strict(),
  output: z.object({ at: z.string().datetime() }),
  examples: [{ input: { ...example, at: '2030-01-01T08:00:00+01:00' } }],
  async handler(ctx, { itemId, at, locales, site }) {
    requireEntitled(ctx.principal, 'mailing.enabled');
    await requireBulkSender(ctx);
    const item = await draft(ctx, itemId);
    if (!can(ctx.principal, 'content:publish'))
      throw refusal('authorization', 'missing capability content:publish', 'forbidden');
    const now = ctx.clock.now();
    const time = new Date(at);
    if (time <= now)
      throw refusal('schedule-time', 'the send must be in the future', 'invalid_input');
    const previous = await ctx.mailEditions.schedule(itemId);
    if (previous && !previous.failure && previous.at <= now)
      throw refusal('schedule-due', 'the planned moment has arrived');
    const made = await Promise.all(locales.map((locale) => editionLocale(ctx, item, locale, site)));
    if (made.some((m) => m.list !== made[0]!.list))
      throw refusal('lists-differ', 'the locales name different lists');
    if (!(await ctx.supporters.audience(made[0]!.list)).recipients)
      throw refusal('no-recipients', 'the list has no recipients');
    const plan: EditionSchedule = {
      id: ctx.ids.next(),
      itemId,
      at: time,
      locales,
      site,
      actor: storedActor(ctx.principal.actor),
      failure: null,
    };
    await ctx.mailEditions.setSchedule(plan);
    await ctx.jobs.enqueue({
      type: 'mailing.edition.schedule',
      key: jobKey('mailing.edition.schedule', plan.id),
      runAt: time,
      payload: { itemId, scheduleId: plan.id },
    });
    return { at: time.toISOString() };
  },
});

export const unscheduleEdition = defineUseCase({
  name: 'mailing.edition.unschedule',
  kind: 'command',
  description:
    'Withdraw a planned newsletter send before its moment. Nothing is published or sent.',
  requires: 'mailing:send',
  effect: 'send',
  input: target,
  output: z.object({ withdrawn: z.boolean() }),
  examples: [{ input: { itemId: example.itemId } }],
  async handler(ctx, { itemId }) {
    await draft(ctx, itemId);
    const plan = await ctx.mailEditions.schedule(itemId);
    if (!plan || plan.failure) return { withdrawn: false };
    if (plan.at <= ctx.clock.now()) throw refusal('schedule-due', 'the planned moment has arrived');
    await ctx.mailEditions.clearSchedule(itemId);
    return { withdrawn: true };
  },
});

// A current operator membership or a current key (including the key backing an MCP session).
// Agent sessions in the current authentication contract carry precisely their key's grants.
async function currentGrants(
  ctx: TransactionContext,
  actor: EditionSchedule['actor']
): Promise<Capability[]> {
  if (actor.kind === 'operator')
    return (await ctx.members.lockCapabilities(actor.operatorId)) ?? [];
  if (actor.kind === 'api-key' || actor.kind === 'agent')
    return (await ctx.apiKeys.lockActive(actor.keyId, ctx.clock.now())) ?? [];
  return [];
}

export async function failEditionSchedule(
  ctx: TransactionContext,
  job: JobPayload<'mailing.edition.schedule'>,
  failure: EditionScheduleFailure
) {
  if (!(await ctx.content.lock(job.itemId))) return;
  const plan = await ctx.mailEditions.schedule(job.itemId);
  if (plan?.id === job.scheduleId && !plan.failure)
    await ctx.mailEditions.setSchedule({ ...plan, failure });
}

export async function runScheduledEdition(
  ctx: TransactionContext,
  job: JobPayload<'mailing.edition.schedule'>
): Promise<JobOutcome> {
  const item = await ctx.content.lock(job.itemId);
  if (!item || item.profile !== 'edition') return {};
  const plan = await ctx.mailEditions.schedule(item.id);
  if (!plan || plan.id !== job.scheduleId || plan.failure) return {};
  const now = ctx.clock.now();
  if (now < plan.at) return { next: plan.at };
  let failure: EditionScheduleFailure | null = null;
  if (now.getTime() - plan.at.getTime() > HOUR) failure = 'late';
  else if (!active(ctx.principal)) failure = 'suspended';
  const capabilities = failure ? [] : await currentGrants(ctx, plan.actor);
  if (
    !failure &&
    (!grants(capabilities, 'mailing:send') || !grants(capabilities, 'content:publish'))
  )
    failure = 'authorization';
  if (!failure && ctx.clock.now().getTime() - plan.at.getTime() > HOUR) failure = 'late';
  if (failure) {
    await ctx.mailEditions.setSchedule({ ...plan, failure });
    return {};
  }
  await sendEditionNow(
    { ...ctx, principal: { ...ctx.principal, actor: plan.actor, capabilities } },
    {
      itemId: item.id,
      locales: plan.locales,
      site: plan.site,
      expectedRevisionId: item.latestRevisionId,
    },
    plan.id
  );
  return {};
}
