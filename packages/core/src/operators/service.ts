// Members and API keys of one tenant (TODO #7). Every use case that manages them needs
// `tenant:admin`: managing who may do what is the one thing an API key or agent can never do
// (keys never carry that capability, see model.ts). `tenant.member_name.list` is the one read
// below that: a stored actor names an operator by id only (ADR 035 rule 4), so every screen that
// shows who saved a revision resolves the id through it. All writes of one tenant's memberships
// take the tenant's membership lock first, so two admins acting at once cannot both pass the "an
// admin remains" check.
//
// What a membership change does to keys (fundamentcheck 2026-10-21): a key is attributed to the
// operator who made it, and they have seen its token. Removing that operator revokes the keys
// they made; reducing their capabilities revokes those keys that now exceed them. Keys made by
// the system (the seed) are never touched. Rejected: leaving such keys alive, which turns every
// departure into a credential that keeps working, and deleting them, which loses attribution
// (ADR 009 rule 9).
//
// Who acts is read again under that lock (TODO #20a). The principal is loaded at the start of a
// request, outside the tenant transaction; a removal or demotion committed in between would
// otherwise let a former admin make a key or change members with the rights they just lost.
// Every write here takes the lock first and then acts with the capabilities the actor holds now,
// so a key is either committed before the change (and revoked by it) or refused. Rejected: a
// database guard on `api_keys`, which repeats `covers` in SQL and still needs the same lock;
// `serializable` transactions, which make every front handle retries.
//
// An installation can make invitations wait for the hoster (`invitationsAwaitHoster`, for a host
// whose identity provider has no self-registration: the mail's button only works once the hoster
// has made the account). Then an operator's invitation and "send again" change what they always
// changed and publish no event, so no mail leaves; the hoster reads the open invitations and lets
// a mail go (operators/open-invitations.ts). What the system invites (setup, the command line) is
// the hoster's own act and is never held. Rejected: publishing the event and holding it in the
// mail subscriber, which leaves an undelivered event for the outbox to retry and to report as lag.

import { z } from 'zod';
import { requireEntitled, withinLimit } from '../entitlements/guards.js';
import { notFound, UseCaseError } from '../errors.js';
import type { TransactionContext } from '../ports.js';
import type { Capability } from '../principal.js';
import { defineUseCase } from '../registry.js';
import {
  ApiKeyView,
  Capabilities,
  Email,
  INVITE_RESEND_COOLDOWN_SECONDS,
  InvitationMail,
  KeyCapabilities,
  MEMBER_INVITED,
  Member,
  MemberView,
  generateApiKey,
  invitationOpen,
  withRole,
  type MemberInvitedProps,
} from './model.js';
import './ports.js';
import '../forms/ports.js';
import { emailKey } from '../supporters/email-key.js';
import { exampleId } from '../util/ids.js';

const OperatorId = z.string().guid();

/** The capabilities `held` grants, read the way `can` reads them. */
const covers = (held: readonly Capability[], wanted: readonly Capability[]) =>
  held.includes('tenant:admin') || wanted.every((c) => held.includes(c));

async function requireMember(ctx: TransactionContext, operatorId: string): Promise<Member> {
  const member = await ctx.members.get(operatorId);
  if (!member) throw notFound('member', 'that operator id');
  return member;
}

/**
 * Take the membership lock and return the capabilities the actor holds now. An operator is read
 * again under the lock; background work has no membership and acts with its principal. An API
 * key or agent never holds `tenant:admin`, so reaching here with one is refused, not let through.
 */
async function lockAsCurrentActor(ctx: TransactionContext): Promise<readonly Capability[]> {
  await ctx.members.lock();
  const { actor } = ctx.principal;
  if (actor.kind === 'system') return ctx.principal.capabilities;
  if (actor.kind !== 'operator')
    throw new UseCaseError('forbidden', `${actor.kind} cannot manage members or keys`);
  const current = await ctx.members.get(actor.operatorId);
  if (!current) throw new UseCaseError('forbidden', 'stale_actor: you are no longer a member');
  if (!current.capabilities.includes('tenant:admin'))
    throw new UseCaseError('forbidden', 'stale_actor: you no longer hold tenant:admin');
  return current.capabilities;
}

/** Under the lock: refuse a change that would leave the tenant without an admin. */
async function ensureAdminRemains(ctx: TransactionContext, losing: string): Promise<void> {
  const admins = (await ctx.members.list()).filter(
    (m) => m.capabilities.includes('tenant:admin') && m.operatorId !== losing
  );
  if (admins.length === 0)
    throw new UseCaseError('conflict', 'a site needs at least one member with tenant:admin');
}

/**
 * One outbox event per invitation mail. It names the membership by operator id and
 * nothing else: the mail subscriber (operators/mail.ts) reads the row, so the address sits in no
 * event, job or log, and an invitation that was used or withdrawn meanwhile sends nothing.
 */
export async function publishInvitation(
  ctx: TransactionContext,
  operatorId: string
): Promise<void> {
  const props: MemberInvitedProps = { operatorId };
  await ctx.events.publish({
    id: ctx.ids.next(),
    type: MEMBER_INVITED,
    tenantId: ctx.principal.tenantId,
    occurredAt: ctx.clock.now(),
    actor: ctx.principal.actor,
    props: { ...props },
  });
}

/** Whether this actor's invitation mail waits for the hoster; only an operator's ever does. */
const mailHeld = (ctx: TransactionContext): boolean =>
  ctx.platform.invitationsAwaitHoster && ctx.principal.actor.kind === 'operator';

/** Publish the invitation unless it waits for the hoster, and say which. */
async function sendOrHold(ctx: TransactionContext, operatorId: string): Promise<InvitationMail> {
  if (mailHeld(ctx)) return 'held';
  await publishInvitation(ctx, operatorId);
  return 'sent';
}

/** Refuse a second invitation mail to `email` within a day; the first of an invitation is free. */
export async function takeInvitationTurn(ctx: TransactionContext, email: string): Promise<void> {
  const key = await emailKey(ctx.principal.tenantId, email, 'rate-limit');
  if (
    !(await ctx.rateLimits.cooldown(`tenant.member.invite:${key}`, INVITE_RESEND_COOLDOWN_SECONDS))
  )
    throw new UseCaseError('conflict', 'an invitation went to that address today already', [
      { path: 'operatorId', message: 'operators.invite.resendLimited' },
    ]);
}

/** Revoke the keys `operatorId` made that `remaining` no longer covers; returns how many. */
async function revokeKeysBeyond(
  ctx: TransactionContext,
  operatorId: string,
  remaining: readonly Capability[]
): Promise<number> {
  const now = ctx.clock.now();
  let revoked = 0;
  for (const key of await ctx.apiKeys.createdBy(operatorId))
    if (!covers(remaining, key.capabilities) && (await ctx.apiKeys.revoke(key.id, now)))
      revoked += 1;
  return revoked;
}

export const listMembers = defineUseCase({
  name: 'tenant.member.list',
  kind: 'query',
  description: 'List the operators who are members of this site, with their capabilities.',
  requires: 'tenant:admin',
  // Strict: an input without fields still refuses what it does not know.
  input: z.object({}).strict(),
  output: z.object({ members: z.array(MemberView) }),
  examples: [{ input: {} }],
  async handler(ctx) {
    return { members: (await ctx.members.list()).map(withRole) };
  },
});

/**
 * Who the current members are, by id, in a few words: the name, or the address when the member
 * has none. Every reader of content may ask, because a revision, a presence line and a conflict
 * name their author by operator id only (ADR 035 rule 4). An id that is not here is a former team
 * member, removed or erased; the caller shows that, never a stored address.
 * An invitation nobody has logged in with is left out: that person cannot be the author of
 * anything, and their row has no name, so listing it would hand the invited address to every
 * `content:read` key and agent, which revisions never did.
 * Rejected: a name column beside each stored actor (a copy again, the thing rule 4 removes), and
 * the full member list (capabilities and pending state are `tenant:admin`'s).
 */
export const listMemberNames = defineUseCase({
  name: 'tenant.member_name.list',
  kind: 'query',
  description:
    'Name the current members of this site by operator id, to show who saved a revision or is editing.',
  requires: 'content:read',
  input: z.object({}).strict(),
  output: z.object({
    members: z.array(z.object({ operatorId: z.string().guid(), label: z.string() })),
  }),
  examples: [{ input: {} }],
  async handler(ctx) {
    return {
      members: (await ctx.members.list())
        .filter((m) => !m.pending)
        .map((m) => ({ operatorId: m.operatorId, label: m.name ?? m.email })),
    };
  },
});

export const inviteMember = defineUseCase({
  name: 'tenant.member.invite',
  kind: 'command',
  description:
    'Give an e-mail address capabilities on this site; the person gets access by logging in with that verified address. `mail` says whether the invitation mail was sent or is held until the hoster has made their account.',
  requires: 'tenant:admin',
  consumes: 'operators.max',
  input: z.object({ email: Email, capabilities: Capabilities }),
  output: MemberView.extend({ mail: InvitationMail }),
  examples: [{ input: { email: 'editor@example.org', capabilities: ['content:write'] } }],
  async handler(ctx, { email, capabilities }) {
    await lockAsCurrentActor(ctx);
    if (await ctx.members.findByEmail(email))
      throw new UseCaseError('conflict', 'that address is already a member of this site');
    // Under the lock, so two invitations at once cannot both take the last seat.
    withinLimit(ctx, 'operators.max', await ctx.usage.operators());
    const target = await ctx.operators.forInvite(email, ctx.ids.next());
    if (target === 'ambiguous')
      throw new UseCaseError(
        'conflict',
        'several accounts log in with that address; it cannot be invited by address'
      );
    if (await ctx.members.get(target.id))
      throw new UseCaseError('conflict', 'that operator is already a member of this site');
    await ctx.members.insert(target.id, capabilities, ctx.clock.now());
    const mail = await sendOrHold(ctx, target.id);
    return { ...withRole(await requireMember(ctx, target.id)), mail };
  },
});

/**
 * Send the invitation mail again. Only while the invitation is open (the person has not
 * logged in since), and at most once per address per day, as the reader's sign-in link: the
 * first mail of `tenant.member.invite` does not count, so a resend right after an invitation that
 * went to a spam folder works. The bucket holds a keyed hash, never the address.
 * Rejected: a new token or link per resend (the mail carries no secret; access is the login with
 * the verified address, ADR 002 rule 3) and resending to every member (an active member needs no
 * invitation).
 * Where invitations wait for the hoster, this waits too: it answers `held`, sends nothing and
 * leaves the day's one mail for the hoster to let go.
 */
export const resendInvitation = defineUseCase({
  name: 'tenant.invitation.resend',
  kind: 'command',
  description:
    'Send the invitation mail to a member who has not logged in since they were invited; at most once per address per day. `mail` is `held` where invitations wait for the hoster: then nothing is sent.',
  requires: 'tenant:admin',
  input: z.object({ operatorId: OperatorId }),
  output: z.object({ operatorId: OperatorId, mail: InvitationMail }),
  examples: [{ input: { operatorId: exampleId(0x1) } }],
  async handler(ctx, { operatorId }) {
    await lockAsCurrentActor(ctx);
    const member = await requireMember(ctx, operatorId);
    if (!invitationOpen(member))
      throw new UseCaseError('conflict', 'that invitation has been used: they logged in', [
        { path: 'operatorId', message: 'operators.invite.used' },
      ]);
    if (mailHeld(ctx)) return { operatorId, mail: 'held' as const };
    await takeInvitationTurn(ctx, member.email);
    await publishInvitation(ctx, operatorId);
    return { operatorId, mail: 'sent' as const };
  },
});

export const updateMember = defineUseCase({
  name: 'tenant.member.update',
  kind: 'command',
  description:
    'Replace the capabilities of a member; their API keys that exceed the new capabilities are revoked.',
  requires: 'tenant:admin',
  input: z.object({ operatorId: OperatorId, capabilities: Capabilities }),
  output: MemberView.extend({ revokedKeys: z.number().int() }),
  examples: [
    {
      input: {
        operatorId: exampleId(0x1),
        capabilities: ['content:read'],
      },
    },
  ],
  async handler(ctx, { operatorId, capabilities }) {
    await lockAsCurrentActor(ctx);
    const member = await requireMember(ctx, operatorId);
    if (member.capabilities.includes('tenant:admin') && !capabilities.includes('tenant:admin'))
      await ensureAdminRemains(ctx, operatorId);
    await ctx.members.update(operatorId, capabilities);
    const revokedKeys = await revokeKeysBeyond(ctx, operatorId, capabilities);
    return { ...withRole(await requireMember(ctx, operatorId)), revokedKeys };
  },
});

export const removeMember = defineUseCase({
  name: 'tenant.member.remove',
  kind: 'command',
  description: 'Remove a member from this site and revoke the API keys they created.',
  requires: 'tenant:admin',
  input: z.object({ operatorId: OperatorId }),
  output: z.object({ operatorId: OperatorId, revokedKeys: z.number().int() }),
  examples: [{ input: { operatorId: exampleId(0x1) } }],
  async handler(ctx, { operatorId }) {
    await lockAsCurrentActor(ctx);
    const member = await requireMember(ctx, operatorId);
    if (member.capabilities.includes('tenant:admin')) await ensureAdminRemains(ctx, operatorId);
    await ctx.members.remove(operatorId);
    return { operatorId, revokedKeys: await revokeKeysBeyond(ctx, operatorId, []) };
  },
});

export const listKeys = defineUseCase({
  name: 'tenant.key.list',
  kind: 'query',
  description: 'List the API keys of this site, revoked ones included; never the token itself.',
  requires: 'tenant:admin',
  // Strict: an input without fields still refuses what it does not know.
  input: z.object({}).strict(),
  output: z.object({ keys: z.array(ApiKeyView) }),
  examples: [{ input: {} }],
  async handler(ctx) {
    return { keys: (await ctx.apiKeys.list()).map(withRole) };
  },
});

export const createKey = defineUseCase({
  name: 'tenant.key.create',
  kind: 'command',
  description:
    'Create an API key with a subset of your capabilities (never tenant:admin); the token is returned once and never again.',
  requires: 'tenant:admin',
  // Keys are a switch (`api_keys`), not a counted limit.
  consumes: null,
  input: z.object({ name: z.string().trim().min(1).max(100), capabilities: KeyCapabilities }),
  output: z.object({ id: z.string().guid(), token: z.string(), prefix: z.string() }),
  examples: [{ input: { name: 'Newsletter sync', capabilities: ['supporters:read'] } }],
  async handler(ctx, { name, capabilities }) {
    requireEntitled(ctx.principal, 'api_keys');
    // Before the insert, so a concurrent removal or demotion either sees this key or refuses it.
    const held = await lockAsCurrentActor(ctx);
    const beyond = capabilities.filter((c) => !covers(held, [c]));
    if (beyond.length)
      throw new UseCaseError('forbidden', `a key cannot get ${beyond.join(', ')}: you lack it`);
    const id = ctx.ids.next();
    const { token, prefix, hash } = await generateApiKey();
    await ctx.apiKeys.insert({
      id,
      name,
      prefix,
      keyHash: hash,
      capabilities,
      createdBy: ctx.principal.actor,
      createdAt: ctx.clock.now(),
      expiresAt: null,
    });
    return { id, token, prefix };
  },
});

export const revokeKey = defineUseCase({
  name: 'tenant.key.revoke',
  kind: 'command',
  description: 'Revoke an API key; it stops working on its next request and stays listed.',
  requires: 'tenant:admin',
  input: z.object({ id: z.string().guid() }),
  output: z.object({ id: z.string().guid() }),
  examples: [{ input: { id: exampleId(0x1) } }],
  async handler(ctx, { id }) {
    if (!(await ctx.apiKeys.revoke(id, ctx.clock.now()))) throw notFound('active API key');
    return { id };
  },
});
