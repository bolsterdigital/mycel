// What stands where the body of a closed item was left out (ADR 016 rule 3): why, and what a
// visitor can do about it. It never decides; `gate` on the published item says the core cut the
// body. It looks the same whatever form the site chose (ADR 050 rule 2), and takes the site's own
// words for the wall, except for a signed-in reader, whom it tells something else.

import { contentPath, pick, type PublishedItem } from '@mycel/core';
import { ui } from '../../../../i18n/index.js';
import type { RenderBlock } from '../../../blocks/model.js';
import { sitePath, type Site } from '../../site.js';
import { READER_FEEDS_PATH, READER_PATH } from '../reader.js';
import { wallLogo, type WallCard, type WallLink } from './message.js';
import { newsletterHref, readAsVisitor, siteNewsletter, subscriptionLabel } from './offers.js';

export interface PublicGate extends WallCard {
  prompt: NonNullable<PublishedItem['gate']>['prompt'];
  /**
   * The sign-in page, which comes back to this address; for a signed-in reader without the tier
   * their account. `path` is the address from the site's root, for the Markdown.
   */
  action: { href: string; path: string; label: string };
}

/** The prompt of a cut item in this locale. */
export async function closedGate(
  site: Site,
  item: PublishedItem,
  locale: string
): Promise<PublicGate> {
  const t = ui(locale);
  const fallback = site.tenant.defaultLocale;
  const { prompt, join: joinPath, payable, prices } = item.gate!;
  const here = contentPath(item, locale, fallback);
  const reader = prompt === 'tier';
  const path = reader ? READER_PATH : `${READER_PATH}?return=${encodeURIComponent(here)}`;
  const action = {
    href: sitePath(site, path),
    path,
    label: t(reader ? 'reader.gate.tier.action' : 'reader.gate.signin.action'),
  };
  // When one of the item's tiers sells a membership, its signup page is the button and signing in
  // moves to the strip. Never "become a member" while nobody can (ADR 050 rule 8).
  const join: WallLink | null = joinPath
    ? { href: sitePath(site, joinPath), label: subscriptionLabel({ payable, prices }, locale) }
    : null;
  const others: WallLink[] = [];
  // An episode is also heard in a podcast app, at the member's own address. Not for a reader
  // whose access does not reach this episode: their address would leave it out as well.
  if (item.podcast?.kind === 'episode' && !reader)
    others.push({ href: sitePath(site, READER_FEEDS_PATH), label: t('public.podcasts.personal') });
  const newsletter = reader ? null : await siteNewsletter(site);
  if (newsletter)
    others.push({
      href: newsletterHref(site, newsletter, locale, here),
      label: t('reader.gate.newsletter'),
    });
  const { wall } = await readAsVisitor(
    site,
    async (ctx) => (await ctx.siteSettings.paywall()).value
  );
  const own = (key: 'title' | 'body') =>
    reader || !wall[key] ? undefined : pick(wall[key], locale, fallback);
  const title = reader
    ? 'reader.gate.tier.title'
    : !join
      ? 'reader.gate.signin.title'
      : payable
        ? 'reader.gate.join.title'
        : 'reader.gate.closed.title';
  const body = join
    ? payable
      ? 'reader.gate.join.body'
      : 'reader.gate.closed.body'
    : reader
      ? 'reader.gate.tier.body'
      : item.access === 'tier'
        ? 'reader.gate.signin.tier'
        : 'reader.gate.signin.members';
  return {
    prompt,
    logo: await wallLogo(site),
    title: own('title') ?? t(title),
    body: own('body') ?? t(body),
    action,
    strip: join && {
      lead: t(reader ? 'reader.gate.signedIn' : 'reader.gate.member'),
      href: action.href,
      label: reader ? action.label : t('reader.gate.login'),
    },
    primary: join ?? action,
    others,
  };
}

/**
 * Where a membership cannot be bought yet, the page offers the newsletter in its place, when the
 * site chose one (ADR 050 rule 9).
 */
export async function offerNewsletter(
  site: Site,
  blocks: readonly RenderBlock[],
  locale: string
): Promise<void> {
  const plans = blocks.flatMap((block) =>
    block.type === 'form' && block.form?.membership?.plan ? [block.form.membership.plan] : []
  );
  if (!plans.length) return;
  const form = await siteNewsletter(site);
  if (!form) return;
  for (const plan of plans)
    plan.newsletter = {
      href: newsletterHref(site, form, locale),
      label: ui(locale)('paywall.newsletter'),
    };
}
