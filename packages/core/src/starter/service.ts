// A new site asks for its examples, and the worker places them. Asking is one short transaction on
// the site's one row and the job queue; placing takes a minute or two, nearly all of it scaling
// photos, so it is a job of its own, and the row says how far it is.
//
// The examples go in through the ordinary use cases, sent by `{ kind: 'system', job: 'starter' }`,
// so what is still an example can be told from what a person made: its latest revision has that
// sender. They only go into an empty site. After a failure the same request finishes what is there;
// a site that has them is left alone.
//
// Not in the use-case registry: a site does not ask for its own examples, its hoster does, once,
// before anybody works in it: `mycel tenants starter`, or the platform API. Both call
// `requestStarter`, in the site's own transaction, so both refuse and accept the same things and
// neither can leave out the audit row, which no Invoker writes here.
// Rejected: filling the site inside `createTenant` (minutes in a platform transaction that has no
// tenant context), and copying a finished example site row by row (skips every check, and carries
// that site's ids and dates along).

import { hashInput } from '../audit/model.js';
import '../audit/ports.js';
import { UseCaseError } from '../errors.js';
import { requireActive } from '../entitlements/guards.js';
import { zodIssues, type Invoker } from '../invoke.js';
import { jobKey } from '../jobs/types.js';
import '../jobs/ports.js';
import type { ErrorReporter, TransactionContext, UnitOfWork } from '../ports.js';
import type { Principal } from '../principal.js';
import type { TenantInfo } from '../tenants/ports.js';
import { StarterInput, type StarterRecord } from './model.js';
import { campaignPack } from './pack.js';
import type { LoadStarterPhoto } from './ports.js';
import { placeSite } from './runner.js';

/** The `job` of the system actor that sends the examples: how an example is told from own work. */
export const STARTER_SENDER = 'starter';

/** Runs of one job before the site is told it failed; between them the queue waits a few seconds. */
export const STARTER_ATTEMPTS = 3;

/** Whether the site has anything of its own that the examples would end up between. */
async function hasContent(ctx: TransactionContext): Promise<boolean> {
  const { total } = await ctx.content.list(
    {},
    { order: { by: 'created', direction: 'asc' }, after: null, offset: 0, limit: 1 }
  );
  return total > 0 || (await ctx.forms.list()).length > 0;
}

/** `raw` with the site's own name and first language where it leaves them out. */
const withDefaults = (raw: unknown, { name, defaultLocale }: StarterSite): unknown =>
  typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? { name, locale: defaultLocale, ...raw }
    : raw;

export type StarterSite = Pick<TenantInfo, 'name' | 'defaultLocale' | 'locales'>;

/**
 * Put the examples of `raw` in the queue for this site and answer where it stands. Asked again
 * while they wait it changes nothing, and neither does it once they are there; after a failure it
 * tries again. A request that does put the site in the queue leaves one audit row, which names
 * `by`: the fingerprint of the platform token, or `cli`.
 */
export async function requestStarter(
  ctx: TransactionContext,
  site: StarterSite,
  raw: unknown,
  by: { actorId: string; requestId: string | null }
): Promise<StarterRecord> {
  requireActive(ctx.principal);
  const parsed = StarterInput.safeParse(withDefaults(raw, site));
  if (!parsed.success)
    throw new UseCaseError(
      'invalid_input',
      'the input for the examples does not match the schema',
      zodIssues(parsed.error)
    );
  const input = parsed.data;
  const now = ctx.clock.now();
  if (!site.locales.includes(input.locale)) {
    const message = `the site is not in "${input.locale}", only in ${site.locales.join(', ')}`;
    throw new UseCaseError('invalid_input', message, [{ path: 'locale', message }]);
  }
  // Refuses a language without examples here, not in the job.
  campaignPack(input, now);

  const current = await ctx.starter.get();
  if (current?.state === 'placed') return current;
  if (!current && (await hasContent(ctx)))
    throw new UseCaseError(
      'conflict',
      'this site already has pages, articles or forms; the examples only go into an empty site'
    );
  const { tenantId } = ctx.principal;
  if (await ctx.starter.request(input, now))
    await ctx.audit.record({
      id: ctx.ids.next(),
      tenantId,
      occurredAt: now,
      actorKind: 'platform',
      actorId: by.actorId,
      operation: 'platform.starter.request',
      effect: null,
      inputHash: await hashInput(ctx.inputHasher, input),
      result: 'ok',
      requestId: by.requestId,
      subjectId: tenantId,
    });
  // Also for a site that is waiting: a job that is still there is left as it is.
  await ctx.jobs.enqueue({
    type: 'starter.place',
    key: jobKey('starter.place', tenantId),
    runAt: now,
    payload: input,
  });
  return (await ctx.starter.get())!;
}

export interface StarterDeps {
  uow: UnitOfWork;
  invoker: Invoker;
  load: LoadStarterPhoto;
  errors?: ErrorReporter | undefined;
}

/**
 * The `starter.place` job: place the examples and settle the row. Throws to be run again, until
 * the last attempt, which leaves the row `failed` and the job done, so that a new request gets a
 * new job. A run that never came back (a worker killed for its memory) counts as an attempt too.
 */
export async function runStarter(
  { uow, invoker, load, errors }: StarterDeps,
  principal: Principal,
  input: StarterInput,
  attempt: number
): Promise<void> {
  const { state, now } = await uow.run(principal, async (ctx) => ({
    state: (await ctx.starter.get())?.state,
    now: ctx.clock.now(),
  }));
  if (state !== 'queued') return;
  const settle = (outcome: 'placed' | 'failed') =>
    uow.run(principal, (ctx) => ctx.starter.settle(outcome, ctx.clock.now()));
  try {
    if (attempt > STARTER_ATTEMPTS)
      throw new Error(`placing the examples did not finish in ${STARTER_ATTEMPTS} attempts`);
    await placeSite(invoker, principal, campaignPack(input, now), {
      load: ({ key }) => load(input.topic, key),
      now,
      resume: true,
    });
  } catch (error) {
    if (attempt < STARTER_ATTEMPTS) throw error;
    errors?.capture(error, { tenantId: principal.tenantId, job: 'starter.place' });
    await settle('failed');
    return;
  }
  await settle('placed');
}
