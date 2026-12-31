// The use-case registry (ADR 009): one list every front reads. packages/api turns it into HTTP
// routes and an OpenAPI document, packages/mcp into tools and resources, apps/web calls it from
// server actions. Adding a use case means adding one entry here; nothing else needs to know.
//
// Why not decorators or a plugin system: a plain array of typed objects is greppable, has no
// runtime magic, and an agent can list every operation in the system by reading this file.

import type { z } from 'zod';
import type { LimitName } from './entitlements/model.js';
import { can, type Capability, type Principal } from './principal.js';
import type { TransactionContext } from './ports.js';

export type UseCaseKind = 'query' | 'command';

/**
 * What a command does beyond writing (ADR 018 rule 5). Each effect has exactly one capability, so
 * "improve this text" can never imply "mail everyone"; `registry-rules.ts` enforces the pairing.
 * The `effect` check of `audit_log` (migration 0015) mirrors this list: a new effect needs a
 * migration before any command carries it, or its audit row is refused.
 */
export type UseCaseEffect = 'publish' | 'send' | 'export' | 'refund' | 'erase';

export const EFFECT_CAPABILITY: Record<UseCaseEffect, Capability> = {
  publish: 'content:publish',
  send: 'mailing:send',
  export: 'supporters:export',
  refund: 'money:refund',
  /** ADR 019 rule 8 with ADR 032: an erasure cannot be undone (migration 0047). */
  erase: 'supporters:erase',
};

/** A valid input with an optional note; the conformance suites run every front against it. */
export interface UseCaseExample<TInput = unknown> {
  input: TInput;
  note?: string;
}

export interface UseCase<
  TInput extends z.ZodTypeAny = z.ZodTypeAny,
  TOutput extends z.ZodTypeAny = z.ZodTypeAny,
> {
  /** Dotted, lowercase, stable: `content.item.create`. Becomes the MCP tool name and the OpenAPI operationId. */
  name: string;
  kind: UseCaseKind;
  /** One sentence for humans and agents. */
  description: string;
  requires: Capability;
  /**
   * Capabilities needed beside `requires`, for a use case that does the work of several in one
   * transaction (ADR 033 rule 10: `campaign.landing.create` also makes a form, which needs
   * `forms:write` and, for a petition or signup, `content:publish`). `authorize` checks them, so
   * every front refuses the same principal before the handler runs, and OpenAPI names them.
   * Rejected: checks inside the handler only (the front-door contract would understate what the
   * call needs, and the conformance suites could not grant exactly enough).
   */
  alsoRequires?: readonly Capability[];
  effect?: UseCaseEffect;
  /**
   * The limit this use case grows (ADR 015): it must call `withinLimit` for it, and the registry
   * conformance proves that by running `examples[0]` with that limit at zero. `null` says "grows
   * nothing countable", which a command named create, invite, add, submit or upload must say
   * explicitly (`registry-rules.ts`), so forgetting a limit cannot pass unnoticed.
   */
  consumes?: LimitName | null;
  /** An API key or agent cannot truthfully claim a human editorial decision. */
  actors?: readonly Principal['actor']['kind'][];
  /**
   * Only a key the hoster issued for this site may call it (`Principal.issuedByHoster`), beside
   * the capabilities it requires. For what the platform keeps to itself although it is the site's
   * own data (ADR 013 rule 1: a site's own font): `tenant:admin` holds every capability, so a
   * capability cannot keep an administrator out. `authorize` checks it, so every front refuses the
   * same principal. Rejected: a capability only such a key holds (an administrator would hold it
   * too) and a check inside the handler (a front that lists what a principal may call would offer
   * it to everyone).
   */
  hosterOnly?: true;
  input: TInput;
  output: TOutput;
  handler: (ctx: TransactionContext, input: z.infer<TInput>) => Promise<z.infer<TOutput>>;
  /**
   * Queries that address one thing can also be an MCP resource (ADR 009 rule 8). Template
   * variables map one-to-one to input fields: `mycel://published/{type}/{slug}` reads `{ type, slug }`.
   */
  resource?: { uriTemplate: string };
  /**
   * At least one valid input (testing.md rule 1). The registry conformance suites in core, api and
   * mcp run every front against `examples[0]`, so a new use case is tested without a new test.
   */
  examples: readonly [UseCaseExample<z.input<TInput>>, ...UseCaseExample<z.input<TInput>>[]];
}

/**
 * The only use cases an anonymous principal reaches, whatever capabilities it carries: what a
 * public page reads and the visitor's own form and opt-in. Everything else is refused, so a new use
 * case is closed until someone adds it here. Rejected: a flag on each use case that closes it,
 * because forgetting the flag then opens it, and resting on the front, which a next front need not
 * repeat.
 */
export const ANONYMOUS_USE_CASES: ReadonlySet<string> = new Set([
  // Measurement (docs/reference/analytics.md): whether the public site counts pageviews, as the Plausible site identifier that
  // every counted page carries anyway; the rest of the setting stays `analytics.settings.get`'s.
  'analytics.tracker.get',
  // A campaign card on a public page (ADR 033 rule 4): only published, public landing pages and
  // aggregates; the reason a card is empty is no more than the page itself already withholds.
  'campaign.card.get',
  // Managed integrations (docs/reference/integrations.md): the switched-on embeds and tag manager
  // container, which every page that uses them shows anyway; parameters of switched-off entries stay
  // `integration.settings.get`'s.
  'integration.placement.get',
  'content.published.get',
  // Title and an excerpt of public, indexable published revisions only; restricted
  // items are left out whole.
  'content.published.find',
  // Addresses and publication facts of published locales only, no document text.
  'content.published.list',
  // Where an old address goes: the current slug of a published, public item, nothing else.
  'content.redirect.resolve',
  // An overview block: published, public revisions in one locale only, as cards.
  'content.overview.get',
  // The count a visitor sees on the campaign's own page, and how long ago the latest acts in it
  // were: nobody's name and no id (ADR 045 rule 13).
  'campaign.live.get',
  // A feed and llms.txt: the same public cards, without noindex or canonical-elsewhere items.
  'content.feed.get',
  // The feed of a podcast that is on: public, indexable episodes only, without
  // any address of a file; what is missing from it stays `content.podcast.get`'s.
  'content.podcast_feed.get',
  // Whether a generated share card exists: a fingerprint of a published, public locale, no text.
  'content.share_card.get',
  // An image a mail shows (ADR 042): checksum, size and alternative text, and only while its item is
  // public and not in the trash. The id is the one in the mail; it names no item and lists nothing.
  'mailing.image.get',
  'content.public_person.get',
  'content.public_person.list',
  'content.public_section.get',
  'content.public_section.list',
  // The pages of the podcasts that are on: the same public cards; a draft is not found or left out.
  'content.public_podcast.get',
  'content.public_podcast.list',
  // The donor's own return page (ADR 005): the signed token names one payment of this site; the
  // answer is its status, amount and checkout, never who gave. It asks the provider and may record
  // a step, as a webhook would; it takes no status, so it cannot mark anything paid.
  'donation.return.check',
  // Donor self-service (ADR 005 rule 6): a signed link from a mail, or the reader's session,
  // names one supporter of this site; these reach that supporter's own gifts and nothing else.
  // Asking for the link answers the same for every address.
  'donation.self.get',
  'donation.self.request',
  'donation.self.update',
  // The return page of a paid membership (MY-254 PR 4): the return token names the payment, and
  // the sign-in link goes to the address that paid, never to the page.
  'donation.signin.request',
  'form.get',
  'form.submit',
  'mailing.opt_in.confirm',
  'mailing.opt_in.get',
  // The recipient's own unsubscribe link (ADR 010 rule 8): the token names the supporter and
  // the list, the tenant is the site's; it can only remove a permission.
  'mailing.opt_out.confirm',
  'mailing.opt_out.get',
  'media.get',
  // Reader sign-in (ADR 016 rule 1): asking for a link, using it once, and reading whether a
  // cookie still names a standing session. The tenant is the site's, never the payload's.
  'reader.session.get',
  'reader.signin.complete',
  'reader.signin.request',
  // The one bar above the header (ADR 045 rule 5): its words and its address, as every page shows
  // them; drafts, planned bars and the ones waiting behind it stay `site.announcement.list`'s.
  'site.announcement.resolve',
  'site.brand.get',
  'site.chrome.get',
  // MY-302: the renderer declares the uploaded faces; the licence is the platform's statement.
  'site.font.list',
  // ADR 036 rule 8: published, public targets only; nothing personalised.
  'site.navigation.resolve',
  // The pre-footer zone: the published, public zone the published navigation places.
  'site.prefooter.get',
  'site.general.get',
  'site.theme.get',
]);

/**
 * What a signed-in reader reaches beside the visitor's list: ending their own session, reading
 * their own account and leaving one of their own lists. Closed the same way, so a reader cookie
 * opens no use case someone forgot to think about.
 */
export const READER_USE_CASES: ReadonlySet<string> = new Set([
  'reader.signout',
  // Self-service (ADR 016 rule 1): the reader's own account and lists, never anyone else's.
  'reader.account.get',
  'reader.subscription.withdraw',
  // Their own feed addresses for a podcast app (ADR 048 rule 11).
  'reader.podcast_feed.create',
  'reader.podcast_feed.delete',
  'reader.podcast_feed.list',
]);

/**
 * The commands that write no audit row (ADR 029 rule 3), closed like `ANONYMOUS_USE_CASES`: a new
 * command is audited until someone adds it here, and the registry rules refuse an entry with an
 * effect or a limit. Rejected: a flag on each use case, where a copied flag goes unnoticed.
 */
export const UNAUDITED_COMMANDS: ReadonlySet<string> = new Set(['content.presence.update']);

export function defineUseCase<TInput extends z.ZodTypeAny, TOutput extends z.ZodTypeAny>(
  useCase: UseCase<TInput, TOutput>
): UseCase<TInput, TOutput> {
  return useCase;
}

export class UseCaseRegistry {
  readonly #cases = new Map<string, UseCase>();

  register(useCase: UseCase): this {
    if (this.#cases.has(useCase.name))
      throw new Error(`use case already registered: ${useCase.name}`);
    this.#cases.set(useCase.name, useCase);
    return this;
  }

  get(name: string): UseCase | undefined {
    return this.#cases.get(name);
  }

  list(): UseCase[] {
    return [...this.#cases.values()];
  }

  /** Authorization check shared by every front, so no front can forget it. */
  authorize(useCase: UseCase, principal: Principal): boolean {
    if (principal.actor.kind === 'anonymous' && !ANONYMOUS_USE_CASES.has(useCase.name))
      return false;
    if (
      principal.actor.kind === 'reader' &&
      !ANONYMOUS_USE_CASES.has(useCase.name) &&
      !READER_USE_CASES.has(useCase.name)
    )
      return false;
    if (useCase.actors && !useCase.actors.includes(principal.actor.kind)) return false;
    if (useCase.hosterOnly && principal.issuedByHoster !== true) return false;
    return requiredCapabilities(useCase).every((c) => can(principal, c));
  }
}

/** Every capability a use case needs: `requires`, then `alsoRequires`. */
export const requiredCapabilities = (useCase: UseCase): Capability[] => [
  useCase.requires,
  ...(useCase.alsoRequires ?? []),
];
