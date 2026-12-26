// A mail to a supporter that bounced, as the hourly reading of the provider records it, so their
// page says why no newsletter goes out. The moment and the provider id are fixed: a second run on
// the same database records nothing twice. In a file of its own because `ui-gate.spec.ts` is at
// its size ceiling. Rejected: waiting for the job itself, which runs once an hour.
import { recordMailOutcome, type Principal, type UnitOfWork } from '@mycel/core';

export async function recordBounce(
  uow: UnitOfWork,
  principal: Principal,
  supporterId: string,
  recipient: string
) {
  const at = new Date(Date.UTC(2026, 10, 3, 9, 7));
  const key = `ui-gate:${supporterId}`;
  await uow.run(principal, async (ctx) => {
    await ctx.mailSends.claim(
      { key, subscriber: 'ui-gate', eventId: supporterId, correlation: 'c'.repeat(64) },
      { at, until: at, expected: null }
    );
    await ctx.mailSends.sent(key, at, key);
    await recordMailOutcome(ctx, { providerId: key, kind: 'bounced', recipient, at });
  });
}
