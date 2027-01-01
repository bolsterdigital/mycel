// The newsletter's settings (ADR 042 rule 4): who it is from and where answers go
// (`mailing.sender.*`). The domain behind the address is proven on Domains, where the same person
// has the DNS provider open; here it is named, with the way there.
// Only an administrator sets it, so only an administrator has the screen; whoever sends reads the
// outcome on the edition itself.
// Rejected: the sender on the site's own settings (the newsletter has an environment of its own),
// and the address as one free field: only the part before the @ is the site's to choose.
import { can, useCases } from '@mycel/core';
import { act, text } from '#lib/server/admin/admin-actions.js';
import { refuse } from '#lib/server/http/refuse.js';
import { SENDING_REFUSED, newsletterFrom, typedLocalPart } from '#lib/server/mail/sender.js';
import { runtime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals }) => {
  const { tenant } = await parent();
  const principal = locals.principal!;
  if (!can(principal, 'tenant:admin')) refuse(403);
  const { refusal, route, managed, domain, mail, sender, from } = await newsletterFrom(
    principal,
    tenant
  );
  return {
    blocked: refusal && SENDING_REFUSED[refusal],
    route,
    // Domains shows its section under the same condition.
    domains: managed && refusal !== 'not-offered',
    domain: domain?.domain ?? null,
    sender,
    from,
    version: mail.version,
    value: mail.value,
  };
};

const posted = (data: FormData) => ({
  name: text(data, 'name').trim(),
  localPart: text(data, 'localPart').trim(),
  replyTo: text(data, 'replyTo').trim(),
  baseVersion: text(data, 'baseVersion'),
});

export const actions: Actions = {
  sender: (event) =>
    act(
      event,
      'sender',
      {
        conflict: 'admin.newsletter.settings.conflict',
        issues: {
          'mailing.sender.name.invalid': 'admin.newsletter.settings.name.invalid',
          'mailing.sender.local-part.invalid': 'admin.newsletter.settings.address.invalid',
        },
      },
      async (principal, data) => {
        const { invoker } = runtime();
        const typed = posted(data);
        const { value } = await invoker.run(useCases.getMailSender, principal, {});
        const { domain } = await invoker.run(useCases.getSendingDomain, principal, {});
        await invoker.run(useCases.updateMailSender, principal, {
          baseVersion: Number(typed.baseVersion),
          sender: {
            name: typed.name || null,
            // Without a domain the field is not on the screen: what was chosen before stays.
            localPart: data.has('localPart')
              ? typedLocalPart(typed.localPart, domain?.domain)
              : value.localPart,
            replyTo: typed.replyTo || null,
          },
        });
        return { action: 'sender', saved: true as const };
      },
      async (e, _principal, data) => ({
        ...posted(data),
        // `sender.replyTo`: the field the refusal is about.
        field: e.issues[0]?.path.split('.')[1] ?? '',
      })
    ),
};
