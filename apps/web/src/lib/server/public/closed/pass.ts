// The site's side of a view pass (ADR 047 rules 5 to 7 and 11): two cookies and the questions asked
// of them. The rules of the pass itself are core's (`visibility/pass.ts`).
//
//   `mycel_view_start`  the secret of the browser that began, with the path to come back to; short.
//   `mycel_view`        the pass, for the pass's own time.
//
// Over HTTPS both are `__Host-` cookies: the sites of one installation share a registered domain,
// and that prefix is what stops one site from planting a cookie for its neighbours. The browser
// demands `Secure` and path `/` for it, so the development path form, where every site lives on
// one host, uses the bare name under the site's own path. `SameSite=Lax`: the member arrives from
// the admin, which is another site, on a top-level navigation.
//
// Neither is an operator cookie: they name nobody, open no admin route and carry no right. The
// return path stays in this browser, so no address of the closed site travels to the admin.
// Rejected: the operator session on the site's address (ADR 014 rule 4), and the return path as a
// query parameter through the admin (one more value to distrust on the way back).

import type { Cookies } from '@sveltejs/kit';
import {
  SITE_PASS_PATH,
  SITE_PASS_START_TTL_MS,
  anonymousPrincipal,
  redeemSitePassCode,
  readIn,
  safeReturnPath,
  setSitePassBar,
  standingSitePass,
  startSitePass,
  type SitePass,
} from '@mycel/core';
import { runtime } from '../../runtime.js';
import { sitePath, siteTenant, type Site } from '../../site.js';

const START = 'mycel_view_start';
const PASS = 'mycel_view';

export interface PassCookie {
  name: string;
  options: { path: string; httpOnly: true; sameSite: 'lax'; secure: boolean };
}

/** The name and flags of one of the two cookies on this site, for the scheme it was asked over. */
export function passCookie(
  site: Pick<Site, 'form' | 'tenant'>,
  url: URL,
  name: string
): PassCookie {
  const https = url.protocol === 'https:';
  const host = https && site.form === 'hostname';
  return {
    name: host ? `__Host-${name}` : name,
    options: {
      path: site.form === 'hostname' ? '/' : `/${site.tenant.slug}`,
      httpOnly: true,
      sameSite: 'lax',
      secure: https,
    },
  };
}

/** A path on this site to come back to; anything else, the pass routes included, is its home. */
export function returnPathOf(site: Site, raw: string | null): string {
  const home = sitePath(site, '/');
  const path = safeReturnPath(raw);
  const base = sitePath(site, '');
  if (!path || (base && path !== base && !path.startsWith(`${base}/`))) return home;
  return path.startsWith(sitePath(site, SITE_PASS_PATH)) ? home : path;
}

/** Where the fixed page's button goes: the start, with the page the visitor asked for. */
export function passStart(site: Site, request: Request, url: URL): string {
  const start = sitePath(site, SITE_PASS_PATH);
  // What a post was sent to is no page to come back to.
  if (request.method !== 'GET' && request.method !== 'HEAD') return start;
  const back = returnPathOf(site, url.pathname + url.search);
  return back === sitePath(site, '/') ? start : `${start}?return=${encodeURIComponent(back)}`;
}

/** Begin in this browser; returns the state for the admin. */
export async function beginPass(
  cookies: Cookies,
  site: Site,
  url: URL,
  returnTo: string
): Promise<string> {
  const { secret, state } = await startSitePass();
  const { name, options } = passCookie(site, url, START);
  cookies.set(name, `${secret}.${returnTo}`, { ...options, maxAge: SITE_PASS_START_TTL_MS / 1000 });
  return state;
}

/**
 * Turn the code into a pass next to this browser's secret. `returnTo` is the page it began for,
 * also when there is no pass in it: on an open site that page opens either way.
 */
export async function enterPass(
  cookies: Cookies,
  site: Site,
  url: URL,
  code: string
): Promise<{ entered: boolean; returnTo: string }> {
  const start = passCookie(site, url, START);
  const [secret, ...rest] = (cookies.get(start.name) ?? '').split('.');
  const returnTo = returnPathOf(site, rest.join('.'));
  if (!secret || !code) return { entered: false, returnTo };
  const pass = await runtime().uow.run(anonymousPrincipal(siteTenant(site), []), (ctx) =>
    redeemSitePassCode(ctx, code, secret)
  );
  if (!pass) return { entered: false, returnTo };
  cookies.delete(start.name, start.options);
  const { name, options } = passCookie(site, url, PASS);
  cookies.set(name, pass.token, { ...options, expires: pass.expiresAt });
  return { entered: true, returnTo };
}

const passToken = (cookies: Cookies, site: Site, url: URL): string | undefined =>
  cookies.get(passCookie(site, url, PASS).name);

/** The pass this browser holds, while it stands. Without its cookie the database is not asked. */
export async function standingPass(
  cookies: Cookies,
  site: Site,
  url: URL
): Promise<SitePass | null> {
  const token = passToken(cookies, site, url);
  if (!token) return null;
  return readIn(runtime().uow, anonymousPrincipal(siteTenant(site), []), (ctx) =>
    standingSitePass(ctx, token)
  );
}

/** Put the team's bar away for this browser, or bring it back. Without a pass nothing happens. */
export async function setTeamBar(
  cookies: Cookies,
  site: Site,
  url: URL,
  shown: { hidden: boolean }
): Promise<void> {
  const token = passToken(cookies, site, url);
  if (!token) return;
  await runtime().uow.run(anonymousPrincipal(siteTenant(site), []), (ctx) =>
    setSitePassBar(ctx, token, shown)
  );
}
