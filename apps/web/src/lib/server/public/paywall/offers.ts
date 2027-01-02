// What a page asks the site's paywall setting for (ADR 050), in the addresses and words of the
// site: the newsletter form it chose, the price in a button, and where a browser keeps what it
// read. The setting and what works now are core's (`content/paywall/offers.ts`); nothing here
// decides who may read an article.

import {
  anonymousPrincipal,
  isSoft,
  paywallNewsletter,
  readIn,
  tierIntervals,
  type FormDefinition,
  type TierPrices,
  type TransactionContext,
} from '@mycel/core';
import { fill, ui } from '../../../../i18n/index.js';
import { formatMoney } from '../../../money.js';
import { runtime } from '../../runtime.js';
import { sitePath, siteTenant, type Site } from '../../site.js';
import { READER_PATH } from '../reader.js';

export const readAsVisitor = <T>(site: Site, read: (ctx: TransactionContext) => Promise<T>) =>
  readIn(runtime().uow, anonymousPrincipal(siteTenant(site), ['content:read', 'forms:read']), read);

/** The signup form of this site's messages while it works, or null. */
export const siteNewsletter = (site: Site): Promise<FormDefinition | null> =>
  readAsVisitor(site, paywallNewsletter);

/** Whether an open article of this site may show a message, so a browser keeps a record at all. */
export const hasSoftPaywall = (site: Site): Promise<boolean> =>
  readAsVisitor(site, async (ctx) => isSoft((await ctx.siteSettings.paywall()).value.form));

/** The page with the newsletter form on its own, from the site's root. */
export const newsletterPath = (formId: string, locale: string, fallback: string): string =>
  `${locale === fallback ? '' : `/${locale}`}/_forms/${formId}`;

/**
 * That page as a link; `from` is the article a reader comes from. It stands on no page an editor
 * made, so the offer works before the site has one.
 */
export const newsletterHref = (site: Site, form: FormDefinition, locale: string, from?: string) =>
  sitePath(site, newsletterPath(form.id, locale, site.tenant.defaultLocale)) +
  (from ? `?${new URLSearchParams({ from })}` : '');

/** The sign-in page that leads back to the article at `from` by way of the reader's own page. */
export const signinHref = (site: Site, from: string): string =>
  `${sitePath(site, READER_PATH)}?${new URLSearchParams({ from })}`;

/** "Become a member from € 5 per month", or the words for a site that cannot take a payment now. */
export function subscriptionLabel(
  offer: { payable?: boolean | undefined; prices?: TierPrices | undefined },
  locale: string
): string {
  const t = ui(locale);
  if (!offer.payable) return t('reader.gate.join.see');
  const interval = tierIntervals(offer.prices ?? {})[0];
  if (!interval) return t('reader.gate.join.action');
  return fill(t(`paywall.join.${interval}` as const), {
    price: formatMoney(offer.prices![interval]!, 'EUR', locale).replace(/\s/g, '\u00a0'),
  });
}

/** The key under which a browser keeps its record: one per site, also where sites share a host. */
export const recordKey = (site: Site): string => `mycel-paywall:${sitePath(site, '')}`;
