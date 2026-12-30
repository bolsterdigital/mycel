// How a visitor reached the page an act was done on (ADR 044 rules 4 to 7): the closed list of
// classes and what may be stored; `arrival-class.ts` derives a class. The referring address and the
// query go in and only a class comes out: no host, search term, `utm_` value or click id reaches a
// caller, so none can reach the database, a log or a message.
//
// The value travels through the visitor's browser as a hidden field and is not trusted when it
// comes back: `acceptArrival` takes a class from the list and an edition this tenant sent, and
// anything else is no arrival, which counts as unknown. It never refuses an act.
//
// Rejected: a hidden value signed by the server (the visitor chooses the referrer and the address
// anyway), and a longer list with one class per search engine or network (a small class points at
// a person sooner, and the result is about kinds of places).

import { z } from 'zod';
import type { TransactionContext } from '../ports.js';
import '../mailing/ports.js';
import '../tenants/ports.js';
import { EDITION_PARAM, arrivalClassOf, type Visit } from './arrival-class.js';
import { isOwnSite, sameSite } from './own-site.js';
import './ports.js';

/** What can be stored, in the order a result shows them. `unknown` is never stored. */
export const ArrivalClass = z.enum(['edition', 'search', 'social', 'website', 'tagged', 'direct']);
export type ArrivalClass = z.infer<typeof ArrivalClass>;

/** The edition is there exactly when the class is `edition`. */
export const Arrival = z.discriminatedUnion('class', [
  z.object({ class: z.literal('edition'), editionId: z.string().guid() }).strict(),
  z.object({ class: ArrivalClass.exclude(['edition']) }).strict(),
]);
export type Arrival = z.infer<typeof Arrival>;

const recording = async (ctx: TransactionContext) =>
  (await ctx.analyticsSettings.get()).value.arrivals;

/**
 * The arrival of the visitor a page with a form is rendered for, or null: the site does not record
 * arrivals, or there is nothing to store. For the server that renders the page, which hands over
 * the request's referrer and address and gets a class back.
 */
export async function arrivalOfVisit(
  ctx: TransactionContext,
  visit: Visit
): Promise<Arrival | null> {
  if (!(await recording(ctx))) return null;
  const asked = z.string().guid().safeParse(visit.url.searchParams.get(EDITION_PARAM));
  const sentEdition =
    asked.success && (await ctx.mailEditions.exists(asked.data)) ? asked.data : null;
  const hostnames = await ctx.hostnames.list();
  return arrivalClassOf({
    ...visit,
    sentEdition,
    isOwnHost: (host) => isOwnSite(host, hostnames) || sameSite(host, visit.url.hostname),
  });
}

/**
 * What of a claimed arrival is stored, or null. Checks the setting again, so a form that was open
 * when recording was switched off stores nothing.
 */
export async function acceptArrival(
  ctx: TransactionContext,
  claimed: unknown
): Promise<Arrival | null> {
  const arrival = Arrival.safeParse(claimed);
  if (!arrival.success || !(await recording(ctx))) return null;
  if (arrival.data.class === 'edition' && !(await ctx.mailEditions.exists(arrival.data.editionId)))
    return null;
  return arrival.data;
}

/** The hidden field's text: the class, and for an edition its id after a colon. */
export const arrivalText = (arrival: Arrival): string =>
  arrival.class === 'edition' ? `edition:${arrival.editionId}` : arrival.class;

/** The text of the hidden field read back; null for anything `arrivalText` does not write. */
export function parseArrivalText(text: string): Arrival | null {
  const [name, editionId, ...rest] = text.split(':');
  if (rest.length) return null;
  const arrival = Arrival.safeParse({
    class: name,
    ...(editionId === undefined ? {} : { editionId }),
  });
  return arrival.success ? arrival.data : null;
}
