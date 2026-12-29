// What the hoster does with the invitations of one site, where the installation makes them wait
// (`PlatformConfig.invitationsAwaitHoster`, operators/service.ts): read who was invited and since
// when, to make their account at the identity provider, and let Mycel's own invitation mail go to
// someone who had an account already and so gets no activation mail from the provider. Beside
// them, who has access at all: the hoster has the provider ask each of them for a second step.
//
// All three run in the site's own transaction under a system principal, like the usage the hoster
// reads (entitlements/service.ts): the platform role gets no grant on members or operators (ADR
// 011 rule 1). They are functions, not use cases: the hoster acts under no membership, so there is
// nothing for the registry to authorise, and a site's own administrator has `tenant.member.list`
// and `tenant.invitation.resend` for the same rows. Letting a mail go is the resend with the
// hoster as actor: the same event, the same one mail per address per day, and an audit row of its
// own in the same transaction, since no Invoker writes one here.
// Rejected: a `released` mark on the membership (a migration and a second state to keep true,
// while the day's cooldown already makes a repeated call send nothing), and reading the addresses
// as `mycel_platform` (a cross-tenant grant on operators for one screen of the portal).

import { hashInput } from '../audit/model.js';
import { requireActive } from '../entitlements/guards.js';
import { notFound, UseCaseError } from '../errors.js';
import type { TransactionContext } from '../ports.js';
import { invitationOpen, type Member, type OpenInvitation, type SiteMember } from './model.js';
import { publishInvitation, takeInvitationTurn } from './service.js';
import './ports.js';

const view = (m: Member): OpenInvitation => ({
  operatorId: m.operatorId,
  email: m.email,
  invitedAt: m.invitedAt,
});

/** The members of this site who have not logged in since they were invited, oldest first. */
export async function listOpenInvitations(ctx: TransactionContext): Promise<OpenInvitation[]> {
  return (await ctx.members.list())
    .filter(invitationOpen)
    .map(view)
    .sort((a, b) => a.invitedAt.localeCompare(b.invitedAt));
}

/** Everyone with a membership of this site, open invitations included, oldest first. */
export async function listSiteMembers(ctx: TransactionContext): Promise<SiteMember[]> {
  return [...(await ctx.members.list())]
    .sort((a, b) => a.invitedAt.localeCompare(b.invitedAt))
    .map((m) => ({
      operatorId: m.operatorId,
      email: m.email,
      invitationOpen: invitationOpen(m),
    }));
}

/**
 * Send the invitation mail of an open invitation, as the platform. `by` is who the audit row
 * names: a fingerprint of the platform token, never the token. Refused for a suspended site
 * (the mail source would send nothing), an invitation that was used, and a second mail to the
 * address within a day, so a repeated call sends one mail.
 */
export async function releaseInvitation(
  ctx: TransactionContext,
  operatorId: string,
  by: { actorId: string; requestId: string | null }
): Promise<OpenInvitation> {
  requireActive(ctx.principal);
  await ctx.members.lock();
  const member = await ctx.members.get(operatorId);
  if (!member) throw notFound('invitation', 'that operator id');
  if (!invitationOpen(member))
    throw new UseCaseError('conflict', 'that invitation has been used: they logged in');
  await takeInvitationTurn(ctx, member.email);
  await publishInvitation(ctx, operatorId);
  await ctx.audit.record({
    id: ctx.ids.next(),
    tenantId: ctx.principal.tenantId,
    occurredAt: ctx.clock.now(),
    actorKind: 'platform',
    actorId: by.actorId,
    operation: 'platform.invitation.send',
    effect: null,
    inputHash: await hashInput(ctx.inputHasher, { operatorId }),
    result: 'ok',
    requestId: by.requestId,
    subjectId: operatorId,
  });
  return view(member);
}
