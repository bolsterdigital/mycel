// The address a site's newsletters leave from, for the screens that name it: the edition overview,
// the send pages and the Domains screen, and why they go nowhere, for every screen that mails a
// list. Core says where bulk mail goes out from (`mailing.domain.get`: the site's own domain, the
// installation's address, or nowhere, with the reason); the address itself is the installation's
// MAIL_FROM, which only the composition root knows, with the site's domain behind the @ once that
// is verified (`bulkAddress`, the one rule the worker uses).
// Rejected: the address in the use case's answer (core would need the installation's address in
// every transaction for a line of text), and MAIL_FROM itself on the screen, which is what this
// replaced: wrong for every site that sends from its own domain.

import { bulkAddress, can, useCases, type BulkRefusal, type Principal } from '@mycel/core';
import { runtime } from '../runtime.js';
import type { UiKey } from '../../../i18n/index.js';

/** Why a site may send no newsletter, in words. */
export const SENDING_REFUSED = {
  'no-sending-domain': 'admin.email.refused.noSendingDomain',
  'not-offered': 'admin.email.refused.notOffered',
} as const satisfies Record<BulkRefusal, UiKey>;

/**
 * A site's sending domain as `mailing.domain.get` reads it, with the sender it gives and, while
 * the site's own domain has a ceiling, the most newsletters it starts per 24 hours (`dailyMax`).
 */
export async function sendingDomainOf(principal: Principal) {
  const rt = runtime();
  const state = await rt.invoker.run(useCases.getSendingDomain, principal, {});
  const sender = bulkAddress(rt.mailFrom.email, state.route, state.domain);
  const dailyMax = state.route === 'own' ? (state.domain?.warmUp?.dailyMax ?? null) : null;
  return { ...state, sender, dailyMax };
}

/**
 * Why this site may send nothing to a list now, for a screen that sets such mail up; null when it
 * may, and for a principal who may not read it.
 */
export async function sendingBlocked(principal: Principal): Promise<UiKey | null> {
  if (!can(principal, 'content:read')) return null;
  const { refusal } = await sendingDomainOf(principal);
  return refusal && SENDING_REFUSED[refusal];
}
