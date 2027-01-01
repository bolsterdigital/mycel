// The invitation mail of a team member: who invites, for which site, in which role, and a
// button to the admin on the platform origin (ADR 014 rule 4: the admin lives on the platform's
// own hostname). The route is the reader's sign-in mail (readers/mail.ts): the outbox event names a
// membership by operator id; this source reads the row and builds the message, so no address sits
// in the outbox, a job payload or a log, and `mail.reconcile` rebuilds exactly what was sent.
//
// The mail carries no secret. Access stays the login with the verified address (ADR 002 rule 3),
// which claims the pending invitation; the button only leads there. The source dries up on its
// own: a removed or erased member (ADR 035), an invitation used by a login since it was made, an
// event older than the membership (removed and invited again: the new invitation has its own
// event) and a suspended site all give no message. Transactional stream: the person was named by a
// team member and joins no list.
// Rejected: a token in the link (a credential in a mailbox, and an auth boundary this change does
// not need), and the address in the event props (one more copy for an erasure to find).

import { t, type MessageKey } from '../i18n/index.js';
import type { Subscriber } from '../ports.js';
import { systemPrincipal } from '../principal.js';
import type { ConfirmationMailDeps } from '../mailing/confirmation.js';
import type { MailAddress, MailMessage } from '../mailing/ports.js';
import { sendOnce, type MailSource } from '../mailing/send-attempts.js';
import { siteAdminUrl } from '../tenants/url.js';
import { MEMBER_INVITED, invitationOpen, type MemberInvitedProps } from './model.js';
import { roleFor, type Role } from './roles.js';
import './ports.js';

export const INVITE_MAIL_SUBSCRIBER = 'tenant.member.invite.mail';

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function renderInviteMail(input: {
  locale: string;
  tenantName: string;
  /** The inviter's name or address; null when the system invited (setup, the command line). */
  inviter: string | null;
  role: Role;
  adminUrl: string;
  from: MailAddress;
  to: string;
}): MailMessage {
  const { locale, adminUrl } = input;
  const params = {
    tenant: input.tenantName,
    inviter: input.inviter ?? '',
    role: t(locale, `mail.invite.role.${input.role}` as MessageKey),
    email: input.to,
  };
  const m = (key: MessageKey) => t(locale, key, params);
  const heading = m('mail.invite.heading');
  const intro = m(input.inviter ? 'mail.invite.intro.by' : 'mail.invite.intro');
  const text = [intro, m('mail.invite.login'), '', adminUrl, '', m('mail.invite.ignore')].join(
    '\n'
  );
  const url = escapeHtml(adminUrl);
  const html = `<!doctype html>
<html lang="${escapeHtml(locale)}">
  <head><meta charset="utf-8"><title>${escapeHtml(heading)}</title></head>
  <body style="font-family:system-ui,sans-serif;line-height:1.5;color:#18181b;max-width:36rem;padding:1.5rem;overflow-wrap:break-word">
    <h1 style="font-size:1.25rem">${escapeHtml(heading)}</h1>
    <p>${escapeHtml(intro)}</p>
    <p>${escapeHtml(m('mail.invite.login'))}</p>
    <p><a href="${url}" style="display:inline-block;background:#18181b;color:#fff;padding:.75rem 1.25rem;border-radius:.5rem;text-decoration:none">${escapeHtml(m('mail.invite.button'))}</a></p>
    <p style="font-size:.875rem;color:#52525b">${escapeHtml(m('mail.confirm.fallback'))}<br><a href="${url}" style="color:#52525b">${url}</a></p>
    <p style="font-size:.875rem;color:#52525b">${escapeHtml(m('mail.invite.ignore'))}</p>
  </body>
</html>`;
  return {
    from: input.from,
    to: { email: input.to },
    subject: m('mail.invite.subject'),
    text,
    html,
    stream: 'transactional',
  };
}

/** The message for a `tenant.member.invited` event, or null once the invitation is of no use. */
export function inviteMailSource(deps: ConfirmationMailDeps): MailSource {
  return async (event) => {
    const { operatorId } = event.props as unknown as MemberInvitedProps;
    if (typeof operatorId !== 'string') return null;
    if (deps.access && (await deps.access(event.tenantId)).status === 'suspended') return null;
    const system = systemPrincipal(event.tenantId, INVITE_MAIL_SUBSCRIBER);
    const { member, inviter } = await deps.uow.run(system, async (ctx) => {
      const by = event.actor?.kind === 'operator' ? event.actor.operatorId : null;
      return {
        member: await ctx.members.get(operatorId),
        inviter: by && by !== operatorId ? await ctx.members.get(by) : null,
      };
    });
    if (!member || !invitationOpen(member)) return null;
    // A later invitation of the same person (removed, then invited again) has its own event.
    if (Date.parse(member.invitedAt) > event.occurredAt.getTime()) return null;
    const tenant = await deps.tenants.findById(event.tenantId);
    if (!tenant) throw new Error(`tenant ${event.tenantId} not found`);
    return renderInviteMail({
      locale: tenant.defaultLocale,
      tenantName: tenant.name,
      inviter: inviter ? (inviter.name ?? inviter.email) : null,
      role: roleFor(member.capabilities),
      adminUrl: siteAdminUrl(deps.platform, tenant.slug),
      from: deps.from,
      to: member.email,
    });
  };
}

/** Sends the invitation after commit, from the outbox, once per event (`sendOnce`). */
export function inviteMailSubscriber(deps: ConfirmationMailDeps): Subscriber {
  const source = inviteMailSource(deps);
  return {
    name: INVITE_MAIL_SUBSCRIBER,
    types: [MEMBER_INVITED],
    async handle(event) {
      const message = await source(event);
      if (message) await sendOnce(deps, event, INVITE_MAIL_SUBSCRIBER, message);
    },
  };
}
