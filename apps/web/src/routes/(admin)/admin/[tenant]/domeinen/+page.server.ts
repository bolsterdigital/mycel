// The site's hostnames (TODO #14), moved verbatim from the tenant home when it became the
// dashboard (#66 PR 1); dev turns it into its own screen in #81. Hostnames are stored as punycode
// and shown in Unicode next to it. A refusal by an entitlement or a suspension is a message that
// names what, never a price (ADR 015 rule 3); the mapping lives in lib/server/admin/admin-actions.ts.
// A pasted URL becomes its hostname before the use case (#102, lib/server/admin/hostname.ts).
// An organisation's main domain is added as its bare and its www name in one go and shown as one
// card (#115, lib/admin/domain-pairs.ts): the card's form carries both names, so checking and
// removing act on both, and "use as the address" under each name posts that name as its button value.
//
// Below the hostnames: the site's sending domain for newsletters (ADR 010 rule 8), on this screen
// because it is the same job with the same DNS provider open. Shown only where the installation
// sends newsletters, its mailer sets sending domains up and the site has mailing; elsewhere there
// is nothing to decide.
// Above them all: whether visitors may see the site at all (ADR 047), because it is the first thing
// an address is about. While there are examples to clear (docs/reference/starter.md), making it
// public asks about them first; it stays the administrator's choice, so the action itself does not.
// The site directory forgets its answers after a change, as for a hostname.
// Rejected: a screen of its own under the newsletter (an administrator sets DNS, an editor sends).
import { domainToUnicode } from 'node:url';
import { entitled, useCases, type Principal, type VerifyResult } from '@mycel/core';
import { act, text } from '#lib/server/admin/admin-actions.js';
import { pastedHostname } from '#lib/server/admin/hostname.js';
import { domainEntries, mainDomainNames } from '#lib/admin/domain-pairs.js';
import { sendingDomainOf } from '#lib/server/mail/sender.js';
import { runtime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals, url }) => {
  await parent();
  const principal = locals.principal!;
  const { invoker } = runtime();
  const { hostnames } = await invoker.run(useCases.listHostnames, principal, {});
  const visibility = await invoker.run(useCases.getSiteVisibility, principal, {});
  const { examples } =
    visibility.allowed && !visibility.open
      ? await invoker.run(useCases.listExamples, principal, {})
      : { examples: [] };
  const sending = entitled(principal, 'mailing.enabled') ? await sendingDomainOf(principal) : null;
  return {
    visibility,
    examples: examples.filter((example) => !example.stays).length,
    cleared: url.searchParams.get('done') === 'examples',
    entries: domainEntries(hostnames.map((h) => ({ ...h, display: domainToUnicode(h.hostname) }))),
    sending: sending?.managed && sending.refusal !== 'not-offered' ? sending : null,
  };
};

const SENDING_ISSUES = {
  'mailing.domain.taken': 'admin.domains.sending.error.taken',
  'mailing.domain.exists': 'admin.domains.sending.error.exists',
  'mailing.domain.none': 'admin.domains.sending.error.none',
  'mailing.domain.changed': 'admin.domains.sending.error.changed',
  'mailing.domain.unmanaged': 'admin.domains.sending.error.unmanaged',
  'mailing.domain.unavailable': 'admin.domains.sending.done.unavailable',
} as const;
const sendingCopy = {
  conflict: 'admin.domains.sending.error.none',
  invalid: 'admin.domains.error.invalid',
  issues: SENDING_ISSUES,
} as const;

export const actions: Actions = {
  updateVisibility: (event) =>
    act(
      event,
      'updateVisibility',
      { conflict: 'admin.error.notFound' },
      async (principal, data) => {
        const rt = runtime();
        const { visibility } = await rt.invoker.run(useCases.updateSiteVisibility, principal, {
          visibility: text(data, 'visibility') === 'public' ? 'public' : 'closed',
        });
        rt.sites.invalidate();
        return {
          action: 'updateVisibility',
          done:
            visibility === 'public'
              ? ('admin.domains.visibility.done.public' as const)
              : ('admin.domains.visibility.done.closed' as const),
        };
      }
    ),
  addSendingDomain: (event) =>
    act(event, 'addSendingDomain', sendingCopy, async (principal, data) => {
      const added = await runtime().invoker.run(useCases.addSendingDomain, principal, {
        domain: pastedHostname(text(data, 'hostname')),
      });
      return {
        action: 'addSendingDomain',
        done: 'admin.domains.sending.done.added' as const,
        hostname: added.domain,
      };
    }),
  verifySendingDomain: (event) =>
    act(event, 'verifySendingDomain', sendingCopy, async (principal) => {
      const check = await runtime().invoker.run(useCases.verifySendingDomainUseCase, principal, {});
      return {
        action: 'verifySendingDomain',
        sendingCheck: {
          hostname: check.domain.domain,
          outcome: !check.checked
            ? ('unavailable' as const)
            : check.verified
              ? ('verified' as const)
              : ('notVerified' as const),
        },
      };
    }),
  removeSendingDomain: (event) =>
    act(event, 'removeSendingDomain', sendingCopy, async (principal) => {
      const removed = await runtime().invoker.run(useCases.removeSendingDomain, principal, {});
      return {
        action: 'removeSendingDomain',
        done: 'admin.domains.sending.done.removed' as const,
        hostname: removed.domain,
      };
    }),
  // Hostnames (TODO #14). After a change the site directory forgets the hostname at once, so
  // the public side does not serve a stale answer for the rest of its cache window.
  addHostname: (event) =>
    act(
      event,
      'addHostname',
      { conflict: 'admin.domains.error.conflict', invalid: 'admin.domains.error.invalid' },
      async (principal, data) => {
        const typed = pastedHostname(text(data, 'hostname'));
        if (text(data, 'scope') !== 'main') {
          const added = await add(principal, typed);
          return {
            action: 'addHostname',
            done: 'admin.domains.done.added' as const,
            hostname: added,
          };
        }
        // Both names or neither: when the www name cannot be added (in use, over the limit),
        // the bare name added a moment ago goes again, so a half pair never stays behind. Two
        // use cases, not one, because each is what an agent would call over MCP as well.
        const { apex, www } = mainDomainNames(typed);
        const added = await add(principal, apex);
        try {
          await add(principal, www);
        } catch (e) {
          await runtime().invoker.run(useCases.removeHostname, principal, { hostname: added });
          runtime().sites.invalidate(added);
          throw e;
        }
        return {
          action: 'addHostname',
          done: 'admin.domains.done.addedPair' as const,
          hostname: added,
        };
      },
      // The form opens again with the kind of domain the operator chose.
      async (_e, _principal, data) => ({ scope: text(data, 'scope') })
    ),
  verifyHostname: (event) =>
    act(
      event,
      'verifyHostname',
      { conflict: 'admin.error.notFound', notFound: 'admin.domains.error.notFound' },
      async (principal, data) => {
        const rt = runtime();
        // A main domain's card checks both of its names.
        const verifies: VerifyResult[] = [];
        for (const hostname of names(data)) {
          const verify = await rt.invoker.run(useCases.verifyHostname, principal, { hostname });
          rt.sites.invalidate(verify.hostname);
          verifies.push(verify);
        }
        return { action: 'verifyHostname', verifies };
      }
    ),
  setPrimaryHostname: (event) =>
    act(
      event,
      'setPrimaryHostname',
      { conflict: 'admin.domains.error.notVerified', notFound: 'admin.domains.error.notFound' },
      async (principal, data) => {
        const rt = runtime();
        // A main domain's card names the chosen name on the button; a single card in its field.
        const h = await rt.invoker.run(useCases.setPrimaryHostname, principal, {
          hostname: text(data, 'primary') || text(data, 'hostname'),
        });
        rt.sites.invalidate();
        return {
          action: 'setPrimaryHostname',
          done: 'admin.domains.done.primary' as const,
          hostname: h.hostname,
        };
      }
    ),
  removeHostname: (event) =>
    act(
      event,
      'removeHostname',
      { conflict: 'admin.domains.error.isPrimary', notFound: 'admin.domains.error.notFound' },
      async (principal, data) => {
        const rt = runtime();
        // A main domain goes with both names; the screen offers this only when neither is the
        // site's address, so the use case's refusal of the primary is the exception here.
        const removed: string[] = [];
        for (const hostname of names(data)) {
          const r = await rt.invoker.run(useCases.removeHostname, principal, { hostname });
          rt.sites.invalidate(r.hostname);
          removed.push(r.hostname);
        }
        return {
          action: 'removeHostname',
          done: 'admin.domains.done.removed' as const,
          hostname: removed.join(', '),
        };
      }
    ),
};

/** Add one custom hostname and forget it in the site directory; returns the stored name. */
async function add(principal: Principal, hostname: string): Promise<string> {
  const rt = runtime();
  const added = await rt.invoker.run(useCases.addHostname, principal, { hostname });
  rt.sites.invalidate(added.hostname);
  return added.hostname;
}

/** The card's hostnames: one for a single name, both for a main domain. */
const names = (data: FormData): string[] =>
  data
    .getAll('hostname')
    .map((v) => String(v).trim())
    .filter(Boolean);
