// What a closed site still answers without a view pass (ADR 047 rule 4). Everything else gets the
// fixed page, a route nobody thought of and an address that does not exist included: a new public
// route is closed until someone names it here, with the reason, and `routes.test.ts` shows the
// change in review. Rejected: a list of what to close (the forgotten route would be the open one),
// and a flag per route file (nobody sees the whole list).

/** Route ids of `(public)/[tenant]` that work on a closed site, and why each may. */
const OPEN: Readonly<Record<string, string>> = {
  '/confirm': 'the signed link of a confirmation mail; shows only our own words',
  '/confirm/[outcome]': 'where that link ends, without the token',
  '/unsubscribe': 'the signed link of a newsletter: leaving must always work',
  '/unsubscribe/one-click': 'the same for the mail provider’s own button (RFC 8058)',
  '/my-giving/[token]': 'a giver’s signed link to their own gifts: stopping must always work',
  '/_mail/[file]': 'an image in a mail that was already sent, by an unguessable id',
  '/media/[id]/[variant]': 'the same for a photo in that mail',
  '/_pass': 'the start of a view pass',
  '/_pass/enter': 'the end of it',
};

const PREFIX = '/(public)/[tenant]';

/** Whether a visitor without a pass gets this route on a closed site. */
export const openOnClosedSite = (routeId: string | null): boolean =>
  routeId === '/.well-known/security.txt' ||
  (!!routeId?.startsWith(PREFIX) && Object.hasOwn(OPEN, routeId.slice(PREFIX.length)));
