// The address a site's newsletters leave from, for the screens that name it: the edition overview,
// the send pages and the Domains screen. Core says where bulk mail goes out from
// (`mailing.domain.get`: the site's own domain, the installation's address, or nowhere); the
// address itself is the installation's MAIL_FROM, which only the composition root knows, with the
// site's domain behind the @ once that is verified (`bulkSender`, the one rule the worker uses).
// Rejected: the address in the use case's answer (core would need the installation's address in
// every transaction for a line of text), and MAIL_FROM itself on the screen, which is what this
// replaced: wrong for every site that sends from its own domain.

import { bulkSender, useCases, type Principal } from '@mycel/core';
import { runtime } from '../runtime.js';

/**
 * A site's sending domain as `mailing.domain.get` reads it, with the sender it gives and, while
 * the site's own domain is new, the most newsletters it starts per 24 hours (`dailyMax`).
 */
export async function sendingDomainOf(principal: Principal) {
  const rt = runtime();
  const state = await rt.invoker.run(useCases.getSendingDomain, principal, {});
  const sender = bulkSender(
    rt.mailFrom.email,
    { ownDomain: state.required ? 'required' : 'optional' },
    state.domain && {
      domain: state.domain.domain,
      verifiedAt: state.domain.verifiedAt ? new Date(state.domain.verifiedAt) : null,
    }
  );
  const dailyMax = state.route === 'own' ? (state.domain?.warmUp?.dailyMax ?? null) : null;
  return { ...state, sender, dailyMax };
}
