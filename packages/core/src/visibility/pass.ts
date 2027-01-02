// The view pass of a site's team (ADR 047 rules 5 to 7 and 11), as steps over the transaction
// context. A closed site opens for it; an open one only shows its holder the team's bar.
//
//   1. the site's address starts it: a secret stays in that browser, its hash goes to the admin;
//   2. the admin, for a signed-in member, issues a code bound to that hash, good for one minute;
//   3. the site's address turns the code into a pass, once, and only next to the secret;
//   4. every request then asks whether the pass stands.
//
// So neither a forwarded address with a code nor a start someone else sent a member lets anyone
// in: the code and the secret are never in one place except the browser that began. Secrets are
// random and stored hashed. The row goes with the membership (a foreign key), so a removed member
// and an erased operator lose their passes in the same transaction.
//
// Like an operator session this is no use case (rule 7): it runs through `uow.run`, outside the
// Invoker, so a suspended site stays viewable for its team and a look around is no audited change.
// Rejected: a signed code without a row (single use and an end need one), a third exception to the
// Invoker's suspension guard (every front would then get a pass operation over MCP and HTTP), and
// binding to the client address (it changes between networks and is shared behind one).

import '../operators/ports.js';
import type { TransactionContext } from '../ports.js';
import '../starter/ports.js';
import { sha256Hex } from '../util/digest.js';
import { randomToken } from '../util/token.js';
import { siteIsOpen } from './model.js';
import type { SitePass } from './ports.js';

const MINUTE_MS = 60_000;
export const SITE_PASS_CODE_TTL_MS = MINUTE_MS;
export const SITE_PASS_TTL_MS = 12 * 60 * MINUTE_MS;
/** How long a browser may take over the login before its start is forgotten. */
export const SITE_PASS_START_TTL_MS = 30 * MINUTE_MS;
/** Passes and open codes of one operator on one site; a newer one ends the oldest. */
export const SITE_PASSES_PER_OPERATOR = 5;

/** Where a pass begins, on the site's own address. */
export const SITE_PASS_PATH = '/_pass';

/** What the site gives the admin instead of the secret. */
export const SITE_PASS_STATE = /^[0-9a-f]{64}$/;

/** A fresh secret for the browser that begins, and the state it sends to the admin. */
export async function startSitePass(): Promise<{ secret: string; state: string }> {
  const secret = randomToken(32);
  return { secret, state: await sha256Hex(secret) };
}

/** A code for this member, or null when the membership ended meanwhile. */
export async function issueSitePassCode(
  ctx: TransactionContext,
  operatorId: string,
  state: string
): Promise<string | null> {
  // The membership row's lock also serialises two issues, so the bound below holds.
  if (!SITE_PASS_STATE.test(state) || !(await ctx.members.lockCapabilities(operatorId)))
    return null;
  const code = randomToken(32);
  const now = ctx.clock.now();
  await ctx.sitePasses.prune(operatorId, SITE_PASSES_PER_OPERATOR - 1);
  await ctx.sitePasses.insert({
    id: ctx.ids.next(),
    operatorId,
    stateHash: state,
    codeHash: await sha256Hex(code),
    createdAt: now,
    expiresAt: new Date(now.getTime() + SITE_PASS_CODE_TTL_MS),
  });
  return code;
}

/** The pass for a code, in the browser that holds the secret; null for anything else. */
export async function redeemSitePassCode(
  ctx: TransactionContext,
  code: string,
  secret: string
): Promise<{ token: string; expiresAt: Date } | null> {
  const token = randomToken(32);
  const at = ctx.clock.now();
  const expiresAt = new Date(at.getTime() + SITE_PASS_TTL_MS);
  const redeemed = await ctx.sitePasses.redeem(
    { codeHash: await sha256Hex(code), stateHash: await sha256Hex(secret) },
    { tokenHash: await sha256Hex(token), at, expiresAt }
  );
  if (!redeemed) return null;
  // Somebody of the team got past the door. The pass is gone in a day, so this is the one moment to
  // keep it for the first steps of a site that came filled (starter/steps.ts); any other keeps
  // nothing, and an open site has no such step.
  const visibility = await ctx.siteVisibility.get();
  if (!siteIsOpen({ entitlements: ctx.principal.entitlements, visibility }))
    await ctx.starter.keepSteps(['view'], at);
  return { token, expiresAt };
}

/** The pass with this token while it stands, or null. */
export const standingSitePass = async (
  ctx: TransactionContext,
  token: string
): Promise<SitePass | null> => ctx.sitePasses.standing(await sha256Hex(token), ctx.clock.now());

/** Put the team's bar away for as long as this pass lasts, or bring it back. */
export const setSitePassBar = async (
  ctx: TransactionContext,
  token: string,
  { hidden }: { hidden: boolean }
): Promise<void> => ctx.sitePasses.setBarHidden(await sha256Hex(token), hidden, ctx.clock.now());
