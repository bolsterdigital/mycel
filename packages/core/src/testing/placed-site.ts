// A site an hour after it got its examples, over the memory store: where the suites about what a
// team then does with it start (starter/examples.test.ts, starter/steps.test.ts). Asking for the
// examples and what the queue does with that have their own suites and build their own site.

import type { ContentDocument } from '../content/model.js';
import { effectiveEntitlements } from '../entitlements/model.js';
import { Invoker } from '../invoke.js';
import { systemPrincipal, type Principal } from '../principal.js';
import { STARTER_SENDER, StarterInput, type StarterGoal } from '../starter/model.js';
import { runStarter } from '../starter/service.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { TENANT, adminOf } from './fixtures.js';
import { FakeClock, MemoryErrorReporter, MemoryUnitOfWork } from './memory.js';

const HOUR = 60 * 60 * 1000;
const PHOTO = new TextEncoder().encode('\0\0\0\x1cftypavif');

export async function placedSite(goals: StarterGoal[] = []) {
  const clock = new FakeClock(new Date('2027-01-05T10:00:00.000Z'));
  const uow = new MemoryUnitOfWork({ clock });
  // Placing takes time, as it does in a worker: what the starter changed is from before it settled.
  const invoker = new (class extends Invoker {
    override run: Invoker['run'] = (...call) => (clock.advance(1000), super.run(...call));
  })(buildRegistry(), uow);
  const admin = adminOf();
  const input = StarterInput.parse({ name: 'Wilgenpark', locale: 'nl', goals });
  await uow.run(admin, (ctx) => ctx.starter.request(input, clock.now()));
  const sender = systemPrincipal(TENANT, STARTER_SENDER, {
    entitlements: effectiveEntitlements({}),
    status: 'active',
  });
  const errors = new MemoryErrorReporter();
  await runStarter({ uow, invoker, load: async () => PHOTO, errors }, sender, input, 1);
  clock.advance(HOUR);

  const { run } = invoker;
  const items = async () => (await run(useCases.listItems, admin, { limit: 100 })).items;
  const bySlug = async (slug: string) => (await items()).find((item) => item.slug === slug)!;
  const documentOf = async (slug: string) =>
    (await run(useCases.getItem, admin, { itemId: (await bySlug(slug)).id })).revision.document;
  /** What a person does: save the page with something of their own in it. */
  const edit = async (slug: string, change: Partial<ContentDocument> = {}, by = admin) => {
    const { id, latestRevisionId } = await bySlug(slug);
    const document = { ...(await documentOf(slug)), lead: { nl: 'Van onszelf' }, ...change };
    return run(useCases.updateItem, by, {
      itemId: id,
      baseRevisionId: latestRevisionId,
      document: document as never,
    });
  };
  const list = () => run(useCases.listExamples, admin, {});
  const stays = async () =>
    Object.fromEntries(
      (await list()).examples
        .filter((example) => example.stays)
        .map(({ slug, stays: why }) => [slug, [why!.reason, ...why!.by.map((item) => item.slug)]])
    );
  const goes = async () => (await list()).examples.filter((e) => !e.stays);
  const clear = async (by: Principal = admin) =>
    run(useCases.deleteExamples, by, { itemIds: (await goes()).map((e) => e.id) });
  return { clock, uow, run, admin, items, bySlug, documentOf, edit, list, stays, goes, clear };
}
