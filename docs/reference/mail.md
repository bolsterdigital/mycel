# Transactional mail delivery

How Mycel sends one transactional message per intent (the double opt-in confirmation today, every transactional mail later), what it does when the provider's answer is lost, and what it promises. Decisions: ADR 019 rule 6, ADR 011, brief #22C. Code: `packages/core/src/mailing/send-attempts.ts` (`sendOnce`, `settleIntent`, `reconcileMail`), `packages/db/src/mailing.ts` (`mailSendsRepository`), `packages/mail-tem/src/tem.ts`.

**What it promises:** a message is never resent blind, and an intent is never closed on the strength of someone else's message. **What it does not promise:** exactly-once delivery. See [Residual risk](#residual-risk).

## The provider contract (Scaleway TEM, v1alpha1)

Verified on 2026-10-22 against the OpenAPI schema (`https://www.scaleway.com/en/developers/api/transactional-email/v1alpha1/schema.yml`).

1. **No idempotency key.** `POST /emails` takes `from`, `to`, `cc`, `bcc`, `subject`, `text`, `html`, `project_id`, `attachments`, `send_before` and `additional_headers`; no request id, no dedupe. The response holds one `Email` object per message with `id` (a UUID) and `message_id`, both assigned by TEM. Mycel sends its intent key as the header `X-Mycel-Send-Key` for investigation, but the `Email` object has no headers field and `GET /emails` cannot filter on one.
2. **Listing.** `GET /emails` filters on `project_id`, `domain_id`, `message_id`, `since`/`until` (on `created_at`, RFC 3339), `mail_from`, `mail_rcpt` (`mail_to` is deprecated), `statuses`, `subject`, `search` and `flags`. `GET /emails/{id}` gives `status` (`unknown | new | sending | sent | failed | canceled`), `try_count`, `last_tries[]` and `flags[]`.
3. **Consequence.** The only identity of a message at the provider is the `id` from the create response. When that response is lost (a timeout after acceptance, a dropped connection, a process that dies between call and commit), nothing at TEM ties that one message to this intent. Recipient, subject and a time window find a _set_ of messages, not an identity. An empty listing proves "not created" only when the call can no longer be running and the listing already shows what was created; Scaleway documents no indexing delay, so the second half is an assumption with a budget.

`TemMailer.lookup` therefore asks for `project_id`, `mail_rcpt`, `subject`, `since`, `until` and `page_size=100`, never `statuses` (the Dreamkit notifier saw internal errors on `statuses=new`), and returns every listed id whatever its status: `failed` or `canceled` still means TEM accepted the message, so the attempt ran. It returns `null` when it cannot answer completely: an HTTP error, no answer, a missing `total_count`, or more matches than one page holds. The adapter lists; the core judges.

4. **Outcomes.** Read on 2026-12-26 in the schema and Scaleway's documentation. `flags[]` holds what happened to a message: `soft_bounce`, `hard_bounce`, `spam`, `mailbox_full`, `mailbox_not_found`, `greylisted`, `blocklisted` and others. `spam` means "identified as spam by Scaleway or by the recipient server": TEM has no separate signal for a reader's own report. Webhooks exist, through Scaleway Topics and Events (signed as SNS), one per domain on the Essential plan; Mycel reads the listing instead ([below](#bounces-and-complaints)).
5. **Refusals.** An error answer is JSON with a `type`; Scaleway's Go SDK names `quotas_exceeded`, `permissions_denied` and `denied_authentication` among them. Which HTTP status a full quota has is documented nowhere (looked for on 2026-12-27), so the adapter reads the type first (`refusesAccount`): one of those three, or a 401, 402, 403 or 429 whatever the body says, means that TEM took nothing for a reason of the account ([below](#refused-mail-that-waits)). Any other 4xx and every 5xx stays an unknown outcome.
6. **Terms.** Scaleway's anti-spam policy for TEM (read on 2026-12-26) excludes "marketing emails such as a newsletter, or mass mailings" and lets Scaleway suspend an account with a high bounce rate. The adapter is therefore for transactional mail and for trials; which provider carries bulk mail is an open decision.

## The intent row and its states

Every message has a row in `mail_sends` (migrations 0006, 0013, 0112) keyed by `<subscriber>:<event id>` (a newsletter: `mailing.edition:<supporter id>:<edition id>`, [below](#newsletter-editions)), holding timestamps, the provider id and a `correlation`, never an address. A row goes with its outbox event, 30 days after the event was processed and never while its `mail.reconcile` job is open ([jobs.md](jobs.md) § Retention); a form mail whose row and event are both gone reads as `expired` in `form.delivery.get`, not as pending. `outcome` and `outcome_at` hold what the provider reported later about a sent message ([below](#bounces-and-complaints)); they change none of the states here. The state is derived; there is no status column:

| State     | Condition                                                                                                                     |
| --------- | ----------------------------------------------------------------------------------------------------------------------------- |
| new       | `attempted_at is null` (or no row)                                                                                            |
| in flight | `sent_at is null and abandoned_at is null and claimed_until > now()`                                                          |
| unknown   | `attempted_at is not null and sent_at is null and abandoned_at is null and (claimed_until is null or claimed_until <= now())` |
| refused   | as unknown, and `refused_at is not null`                                                                                      |
| sent      | `sent_at is not null`                                                                                                         |
| abandoned | `sent_at is null and abandoned_at is not null`                                                                                |

`correlation` is `sha256(tenant_id || '\n' || lower(recipient) || '\n' || subject)` in hex (a check constraint allows nothing else). Intents that a provider listing cannot tell apart share it; reconciliation counts them. `MailSendsRepository.unresolved(now)` returns the unknown and abandoned rows of a tenant and `waiting()` counts the refused ones; the site status page shows both (`ops.status.get`). The platform-wide view runs as its own role, `mycel_ops`, under ADR 011 rule 2 ([platform-api.md](platform-api.md)).

## Sending: one claim, three transactions

`sendOnce(deps, event, subscriber, message)`:

1. **Claim** in one statement (`claim`): an upsert that inserts the intent, or takes it over only when it is not sent, not abandoned, its lease has expired and `attempted_at` is still what the caller read. Postgres serialises the conflict update on the primary key, so of two simultaneous callers exactly one gets a row; the other returns `deferred`. The same transaction plans the job `mail.reconcile:<intent key>` at `attempted_at + RECONCILE_LAG_MS`, so the job exists if and only if the claim committed.
2. **Call** the provider outside any transaction, aborted after `SEND_TIMEOUT_MS`.
3. **Record** `sent_at` and the provider id, or `failed` (`last_error`, and the lease ends now: a failure is an unknown outcome, because a 5xx or a dropped connection can come after acceptance and an adapter cannot tell), or `refused` when the adapter threw `MailRefusedError` ([below](#refused-mail-that-waits)).

The result is `sent | reconciled | skipped | deferred | refused | unknown | abandoned`. `sendOnce` does not throw for the provider: the outbox marks the subscriber delivered once the claim stands, and recovery is the job's.

## Reconciliation: a count, and unknown when in doubt

`settleIntent` decides what an attempt without an outcome became, in this order:

1. `sent_at` set: sent. `abandoned_at` set: abandoned. Lease running: in flight (never reconcile while someone talks to the provider). `refused_at` set: **not sent**, without a look or a lag.
2. Less than `RECONCILE_LAG_MS` since the attempt: unknown (the listing gets its budget).
3. `lookup` over the attempt's window `[attempted_at - CLOCK_SKEW_MS, attempted_at + SEND_TIMEOUT_MS + CLOCK_SKEW_MS]` returns null: unknown.
4. Siblings: this tenant's intents with the same `correlation` whose window overlaps this one, this intent included. _Known_ ids are the provider ids of siblings that are sent; _unaccounted_ ids are the listed ids minus the known ones; _unresolved_ siblings are not sent. An abandoned sibling stays unresolved: it was given up because nobody could place its message, and that message may be the unaccounted one. A sibling that waits after a refusal is not unresolved.
5. No unaccounted id: **not sent**. The provider holds nothing in the window that is not someone else's, and the window is closed. The intent is claimed again (with the `attempted_at` it read as expectation) and sent; after `MAX_SEND_ATTEMPTS` it is abandoned instead. An attempt older than `LISTING_PROOF_MS` stays unknown: nobody documents how long TEM lists a message, so an empty listing proves nothing any more.
6. Exactly one unaccounted id and exactly one unresolved sibling (this one): that message is ours, recorded as **reconciled** with its id. No resend.
7. Anything else (two unaccounted ids, two unresolved intents for one message, a message from outside `mail_sends` with the same address and subject): **unknown**.

So intent B never closes on message A: A's id is known once A is sent, and while A is unresolved itself the count is ambiguous and B stays unknown.

## Refused mail that waits

`MailRefusedError` (`packages/core/src/mailing/ports.ts`) says that the provider answered and took nothing, for a reason that concerns the account and not this message: a full quota, too many requests, a key it refuses. That is the one failure with a known outcome, so it has a route of its own:

1. `refused` records the moment (`refused_at`, and `refused_since` for the first one), ends the lease and gives the attempt back: a refusal never counts towards `MAX_SEND_ATTEMPTS`. The next claim clears `refused_at`, so an attempt after it whose answer is lost is unknown again and takes the careful route.
2. The mail's own `mail.reconcile` job offers it again after as long as it has waited already, at least `RECONCILE_INTERVAL_MS` and at most `REFUSED_MAX_WAIT_MS`, and gives it up after `REFUSED_GIVE_UP_MS`. A mail whose message has lost its purpose (its `MailSource` returns null, as for an expired sign-in link) is given up at the next look.
3. `PausingMailer`, around the adapter in `compose.ts`, stops asking after `REFUSALS_BEFORE_PAUSE` refusals in a row and answers with the last one, first for `FIRST_PAUSE_MS`, doubling to `LONGEST_PAUSE_MS`; then one call tries again, and a success ends it. Refusals of calls that were under way when a pause began do not lengthen it. In memory, per process.
4. A newsletter edition stops at the first refusal and goes on from that member after `LONGEST_PAUSE_MS`, so a long list leaves one waiting mail.

**Offering given-up mail again.** `ops.mail.retry` (`tenant:admin`, a button on the status page) opens up to `RETRY_MAILS` abandoned intents, the longest given up first, with their attempts and their wait at zero, and plans their jobs now. The protocol above decides the rest. Mail given up because it provably never left also has `refused_at`, so it is sent; any other is looked up first, and given up again when that settles nothing.

**Signing up again.** The recipient cooldown of `form.submit` answers a second signup within a day with the same thank-you and no mail. When a confirmation is given up that provably never left, `allowNewSignup` lifts that cooldown in the same transaction, so signing up again works. An uncertain one keeps it: the mail may be in the inbox.

## The `mail.reconcile` job

A tenant job on the jobs table (ADR 011 consequences), payload `{ key, subscriber, eventId }`: ids only. The handler (`packages/api/src/jobs.ts`) reads the event from the outbox as `mycel_worker` (`readOutboxEvent`, the outbox's second reader under ADR 011 rule 1), refuses an event whose tenant is not the job's, plans itself a day later for a suspended tenant (ADR 015 rule 7), rebuilds the message through the subscriber's `MailSource` and runs `reconcileMail`. A terminal outcome finishes the job; `refused` plans the next offer ([above](#refused-mail-that-waits)); `unknown`, `in flight` and `deferred` plan the next look at `RECONCILE_INTERVAL_MS`, until `RECONCILE_GIVE_UP_MS` after the attempt, when the intent is abandoned and stays visible. A missing event or an unknown subscriber is a programming error: the job fails, retries, and once exhausted is findable with its error (`done_at is null and attempts >= max_attempts`). One uncertain message holds up neither the outbox nor any other job: it has its own row and its own `next`.

Archiving processed outbox rows (ADR 011 rule 5) must keep events younger than `REFUSED_GIVE_UP_MS` plus the job's retries, or their open reconcile jobs fail.

## Constants

| Constant                  | Value   | Where                                                 | Why                                                                                     |
| ------------------------- | ------- | ----------------------------------------------------- | --------------------------------------------------------------------------------------- |
| `SEND_TIMEOUT_MS`         | 30 s    | `packages/core/src/mailing/send-attempts.ts`          | the provider call is aborted after this                                                 |
| `CLAIM_SLACK_MS`          | 30 s    | `packages/core/src/mailing/send-attempts.ts`          | time past the call's timeout to commit the outcome                                      |
| `CLAIM_LEASE_MS`          | 60 s    | `packages/core/src/mailing/send-attempts.ts`          | timeout plus slack; a lease that expires without `sent_at` means the outcome is unknown |
| `CLOCK_SKEW_MS`           | 60 s    | `packages/core/src/mailing/send-attempts.ts`          | tolerance between our clock and the provider's `created_at`                             |
| `RECONCILE_LAG_MS`        | 15 min  | `packages/core/src/mailing/send-attempts.ts`          | how long the listing gets to show an attempt; env `MAIL_RECONCILE_LAG_MINUTES`          |
| `RECONCILE_INTERVAL_MS`   | 10 min  | `packages/core/src/mailing/send-attempts.ts`          | the job's next look while the outcome is unknown                                        |
| `RECONCILE_GIVE_UP_MS`    | 24 h    | `packages/core/src/mailing/send-attempts.ts`          | after this, an unknown attempt is abandoned and stays visible                           |
| `MAX_SEND_ATTEMPTS`       | 3       | `packages/core/src/mailing/send-attempts.ts`          | attempts proven not to have arrived before the intent is abandoned                      |
| `REFUSED_GIVE_UP_MS`      | 7 days  | `packages/core/src/mailing/send-attempts.ts`          | how long a refused mail keeps being offered                                             |
| `REFUSED_MAX_WAIT_MS`     | 2 h     | `packages/core/src/mailing/send-attempts.ts`          | the longest wait between two offers                                                     |
| `LISTING_PROOF_MS`        | 7 days  | `packages/core/src/mailing/send-attempts.ts`          | how long after an attempt an empty listing still proves that nothing was sent           |
| `REFUSALS_BEFORE_PAUSE`   | 3       | `packages/core/src/mailing/refused/pausing-mailer.ts` | refusals in a row before calls stop for a while                                         |
| `FIRST_PAUSE_MS`          | 1 min   | `packages/core/src/mailing/refused/pausing-mailer.ts` | the first pause; each refusal after it doubles the next                                 |
| `LONGEST_PAUSE_MS`        | 15 min  | `packages/core/src/mailing/refused/pausing-mailer.ts` | the longest pause, and when an edition looks again                                      |
| `RETRY_MAILS`             | 1000    | `packages/core/src/ops/service.ts`                    | given-up mails per call of `ops.mail.retry`                                             |
| `LOOKUP_PAGE_SIZE`        | 100     | `packages/mail-tem/src/tem.ts`                        | one page of the listing; more matches than this is an answer the core cannot count      |
| `MAIL_OUTCOMES_WINDOW_MS` | 7 days  | `packages/core/src/mailing/outcomes/service.ts`       | how far back each hourly reading of bounces and complaints looks                        |
| `CONFIRM_TTL_MS`          | 14 days | `packages/core/src/mailing/confirmation.ts`           | how long a confirmation link stays valid                                                |

## Residual risk

- **A late listing.** A message that TEM lists only after `RECONCILE_LAG_MS`, after an empty listing let a resend go out, is a duplicate that nobody sees. The budget is the knob: raise `MAIL_RECONCILE_LAG_MINUTES` if the real indexing delay turns out longer. Nobody has measured it yet; that needs production credentials.
- **A lost id.** A message accepted without an id in the response is recorded as sent with no provider id. Its siblings then see an unaccounted id they cannot place and stay unknown until they are given up: safe, not silent.
- **Ambiguity ends in abandonment.** Two intents in one window with one listed message stay unknown, also after one of them is given up, so both end abandoned and visible, even though one of them did arrive. The alternative, letting the survivor adopt the message, could close an intent on someone else's message.

## Configured form mail

Form notifications and designated transactional receipts use the same `sendOnce` and `mail.reconcile` protocol under subscriber `forms.mail`. Each accepted submission pins one event id per action-version/recipient; the source reads immutable resolved copy from that event and rechecks current activation, recipient approval, tenant access and the saved submission binding. Opt-in confirmation can use pinned form-specific copy, with the mandatory platform confirmation link retained. Template changes never resend old submissions. Configuration, quotas, capability boundaries and status/replay operations are documented in [forms](forms.md#private-mail-templates-and-actions).

## Bounces and complaints

A dead address or a reader who reports a mail stops the newsletters to that address (ADR 010 rule 8; `packages/core/src/mailing/outcomes/`).

**Reading.** The hourly platform job `mail.outcomes` asks the provider once for the whole installation (`MailFeedback.outcomes`: the mail created in the last seven days that bounced or was reported). Every tenant then looks up those provider ids among its own `mail_sends`, as `mycel_app` under its own context, so no role reads across tenants and an id of another site means nothing. `recordOutcome` stores the outcome on the send in one conditional update; only the run that stored it appends `email.bounced` or `email.complained` to the log of the supporter who has the address now. An address that was changed or erased since keeps the outcome on the send and touches nobody. A provider that cannot answer completely fails the job, which is retried and, once exhausted, shows on the status page.

**What counts** is the adapter's decision (`outcomeOf`, `packages/mail-tem/src/tem.ts`):

| Provider says                                                                                                | Mycel records                                   |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------- |
| `mailbox_not_found`                                                                                          | bounced                                         |
| `hard_bounce`                                                                                                | bounced, except the row below                   |
| `hard_bounce` with a 5.7.x reply (policy, blocklist, DMARC), or with `spam`, `mailbox_full` or `blocklisted` | nothing: it is about the sender, mail or moment |
| `spam` on a mail that was delivered                                                                          | complained                                      |
| `spam` on a mail that was refused, `soft_bounce`, `greylisted`                                               | nothing                                         |

A sender that lands on a blocklist gets a hard bounce for every reader; taking those for dead addresses would empty the list.

**What follows.** The projection folds the event into `mailBlock` (`{ reason, since }`). Consent and lists stay as they are: a dead mailbox is no withdrawal. Every bulk sender leaves a blocked supporter out: the edition's member page, its rebuild by `mail.reconcile`, a scheduled edition, an announcement to followers and a step of a welcome series (`receivesBulk`, `SupporterRepository.members`). `recipients` of an edition counts who gets it and `skipped` who is left out; both are stored with it. Transactional mail still goes out: someone who asks for a sign-in link gets one. A complaint outlasts a later bounce.

**Starting again.** `consent.given`, the click on the link in a confirmation mail, ends either block. A new address ends a bounce but not a complaint. There is no button for it: an administrator cannot know better than the mail provider that an address works, or decide for the reader who reported a mail. An envelope from outside cannot set a block (`ingest` refuses both types).

**In the admin.** The supporter's page says since when and why no newsletter goes out, and the timeline has the event. The pages that send or show a newsletter say how many confirmed subscribers are left out.

**Trying it.** `MAILER=console` reports a bounce for an address that starts with `bounce+` and a complaint for one that starts with `complaint+`.

## Sending domain

A site's newsletters leave from a domain whose records are proven before the first send, and a new domain starts slowly (ADR 010 rule 8; `packages/core/src/mailing/domain/`). This covers bulk mail only: an edition, an announcement to followers and a step of a welcome series. Every other mail leaves from the address in `MAIL_FROM`. A confirmation, a sign-in link, a mail about a gift and everything a form sends carry the site's name, and so does a test of a form's mail (`siteSender`): whoever gets them knows the organisation, not the software or its host. Mail to the team (an invitation, a result) carries the name in `MAIL_FROM`.

**Three ways to run an installation**, `MAIL_SENDING_DOMAIN`:

| Value                    | A site without a verified domain             | A site with one           |
| ------------------------ | -------------------------------------------- | ------------------------- |
| `installation` (default) | sends from the address in `MAIL_FROM`        | sends from its own domain |
| `site`                   | sends no bulk mail and is told so in advance | sends from its own domain |
| `none`                   | sends no bulk mail and is told so in advance | sends no bulk mail either |

The own sender is the local part of `MAIL_FROM` at the site's domain, under the site's name, until the site chooses its own ([below](#sender-and-reply-address)). `site` needs a mailer that sets sending domains up (`SendingDomainProvider`): `BULK_MAILER` ([below](#newsletters-through-ahasend)) or the console mailer. The configuration refuses it with `MAILER=tem` alone, which does not. Under `installation` one domain's reputation carries every site, which suits one organisation or a trial, not a platform for many.

`none` is for a mailer that may not carry newsletters, as with `MAILER=tem` and no `BULK_MAILER`: TEM's terms exclude them. The default is `installation` there too, so whoever runs the installation sets it. All transactional mail still goes out: confirmations, notifications, results and a test to oneself.

**Use cases.** A site has at most one sending domain (`sending_domains`, migration 0111), and a domain belongs to one site of the installation.

| Use case                | Needs          | Does                                                                                        |
| ----------------------- | -------------- | ------------------------------------------------------------------------------------------- |
| `mailing.domain.get`    | `content:read` | the domain with its records, whether the installation manages domains, and the route in use |
| `mailing.domain.add`    | `tenant:admin` | registers the domain at the provider and stores the records it asks for                     |
| `mailing.domain.verify` | `tenant:admin` | asks the provider now which records it found                                                |
| `mailing.domain.remove` | `tenant:admin` | removes the registration at the provider and the row                                        |

`add` keeps the row only when the provider accepted the domain; a domain another site has is refused without naming that site, before the provider is asked, and so is the domain of `MAIL_FROM`. A removed and re-added domain is a new registration with records of its own, so the old records do not verify it. A check counts only for the registration it looked at: when that one was removed or replaced while the provider answered, nothing is stored, and `verify` refuses with `mailing.domain.changed`.

**Verified** means: the provider says it can send for the domain, it reports a DMARC record, and no record it requires is missing (`recordsVerify`). SPF and DKIM are the provider's records, by whatever names it uses; DMARC is asked for on top of them because mailbox providers refuse bulk mail without it. Each record carries what it is for, where it goes and whether it was found, which is what the admin shows.

**Staying verified.** Adding plans the tenant job `mailing.domain.reverify`, and every check plans the next a day later. Three checks in a row with a missing record withdraw the verification: the site then sends as a site without a domain does, and the admin says why. A provider that does not answer counts as no check, as for a hostname ([hostnames.md](hostnames.md)). Records that come back verify it again at the next check or at Check DNS.

**Warm-up.** Counted from the first bulk mail over the own domain (`first_bulk_at`), a site starts at most `WARM_UP_START` newsletters per rolling 24 hours, twice that each following day, for `WARM_UP_DAYS` days; after that only `mail.bulk_per_minute` limits it. A list larger than the day's room is delivered over several days: the delivery job waits and continues, and nobody gets a mail twice. Both confirmation pages say so before the send button, and the edition's overview says it while the delivery runs. A domain that is removed and added again starts over. The installation's own address has no such ceiling.

**Daily ceiling.** `mail.bulk_per_day` caps the same newsletters for as long as it is set, and where it is 0, the default, the mailer's own start does (`BulkMailPolicy.dailyMax`: 100 with AhaSend, nothing with the console mailer). The lower of this and the warm-up counts (`dailyCeiling`), and `mailing.domain.get` says which it is (`warmUp.grows`). Welcome mails are never held back by it, and take their share of the day's room.

| Constant        | Value | Where                                       | Why                                                                   |
| --------------- | ----- | ------------------------------------------- | --------------------------------------------------------------------- |
| `WARM_UP_START` | 500   | `packages/core/src/mailing/domain/model.ts` | a first day small enough that a bad list costs little reputation      |
| `WARM_UP_DAYS`  | 10    | `packages/core/src/mailing/domain/model.ts` | doubling reaches 256,000 a day on the last day, past any list we host |

**Where a send is refused.** `mailing.edition.send` and `mailing.edition.schedule` refuse with `mailing.edition.no-sending-domain` when the site has no address to send from, and with `mailing.edition.not-offered` where the installation sends no newsletters (`bulkRefusal`; `refusal` in `mailing.domain.get`). The overview, the panel of an article and the confirmation page say so before the button. A scheduled edition that meets it at its moment stays a draft with a reason. An announcement to followers is recorded as skipped (`no_sending_domain`, for either reason), and a welcome step waits a day and looks again, so a domain verified later still delivers it.

**In the admin.** The followers of a section and the welcome mails give the same reason above their settings, with what happens to their mail meanwhile; a test to oneself stays everywhere (`apps/web/src/lib/server/mail/sender.ts`). Domains shows the section where the installation manages sending domains and sends newsletters, and the site has mailing: the address newsletters leave from now, the records with what each is for and whether it was found, the ceiling of a new domain, Check DNS and Remove.

### Sender and reply address

`mailing.sender.update` (`tenant:admin`) says who a site's newsletters are from, `mailing.sender.get` (`content:read`) reads it (`packages/core/src/mailing/domain/sender.ts`). One versioned document on `site_settings` (migration 0135), which a tenant export carries:

| Field       | Empty means                               | Where it holds                                                    |
| ----------- | ----------------------------------------- | ----------------------------------------------------------------- |
| `name`      | the site's name                           | every newsletter, announcement and welcome mail, and a test of it |
| `localPart` | the local part of `MAIL_FROM`             | before the @ of the site's own domain, once that is verified      |
| `replyTo`   | no Reply-To: an answer goes to the `From` | as `name`                                                         |

A site that sends from the installation's address shares it with other sites, so its `localPart` waits for a domain of its own. The sender is read when a mail is built (`newsletterSender`), not stored with the edition, so a correction also holds for the mails of an edition still on its way and for a retry. A test leaves from `MAIL_FROM` with the chosen name and reply address (`newsletterTestSender`). A confirmation mail and everything a form sends keep `siteSender` and have no reply address.

`MailMessage.replyTo` is a field of its own, never a header: AhaSend has `reply_to` and refuses a `reply-to` header beside it, TEM takes `Reply-To` in `additional_headers`.

The sending domain often receives no mail itself: its MX record can point at the provider. Without a reply address answers are then lost, which the screen says. In the admin this is Settings in the newsletter's own menu; the overview of an edition and its confirmation page name the sender and where replies go.

**Export.** `sending_domains` is operational: a registration belongs to this installation's provider account, so an imported site sets its domain up again.

**Trying it.** `MAILER=console` pretends to be such a provider: every record is found at the first check, a domain that starts with `pending.` never verifies, and one that starts with `nodmarc.` has every record but DMARC.

## Newsletter editions

An article with `delivery.email` goes out as a newsletter through these use cases (`packages/core/src/mailing/edition.ts`; ADR 010 rules 6 to 9, ADR 018 rule 4):

| Use case                       | Needs                                                         | Does                                                                                                                         |
| ------------------------------ | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `mailing.edition.get`          | `content:read`                                                | mail from a published article or the latest edition draft, with list and count. With `editionId`: the immutable mail as sent |
| `mailing.edition.list`         | `content:read`                                                | the editions of one article, newest first: when, list, count, locales and subjects, delivered or not; no mail                |
| `mailing.previous_edition.get` | `content:read`                                                | item ids and external story URLs from the previous send of the same list and locale                                          |
| `mailing.edition.test`         | `mailing:send`                                                | that mail to the operator's own address, marked `[Test]`; no edition, no list                                                |
| `mailing.edition.send`         | `mailing:send` (also `content:publish` for profile `edition`) | stores the edition and plans delivery                                                                                        |

`site` (name, root URL, default locale) is input, as for `mailing.email.get`; the admin derives it on the server from the tenant and its primary hostname (`apps/web/src/lib/server/mail/newsletter.ts`), never from a form.

**In the admin.** Ordinary articles retain their Newsletter panel and confirmation page (`content/<id>/email/send`). Profile `edition` has an overview under `nieuwsbrief/edities/<id>` with separate revision-based forms for recipients, subject, preview line, introduction and web version. The overview previews and tests the latest draft. Its confirmation names the list, count, languages and web choice. Sent editions can be duplicated into a new draft with the delivery settings; `content.item.list` filters editions by whether a stored send exists.

Ordinary articles need a published locale; both kinds need a list, subject and public content (ADR 016). Profile `edition` checks draft readiness and uses `expectedRevisionId` to refuse changes after confirmation. The send holds the item lock, checks `content:publish`, refuses a second send or an empty list, and publishes the chosen locales and stores the mail in the same transaction. An edition with `delivery.web: false` is sent without publishing or a read-in-browser link. `send` also refuses past `mail.monthly_max`. Writing or publishing content never sends: the registry conformance holds `mailing:send` to these two commands. The optional localized `delivery.email.preheader` (150 characters, ADR 043) is stored in the mail as hidden preview text; an absent value uses the lead shortened at a word boundary.

**Site content in an edition.** The workspace resolves `overview` and `campaign-card` against published content and offers the current automatic list as an explicit `selection`. An automatic overview in the sent revision records `resolved.at` and `resolved.items` (the ordered item ids per locale, at most 24 each). The web version reads only those ids in that order, using current published cards and live campaign counters. Duplicating removes `resolved` but preserves explicit selections. The HTML and text stored at send contain the cards, event dates and public counter as they appeared then (ADR 043 rule 1).

**Archive addresses.** A list is still a consent scope; creating its signup form creates an ordinary draft page with the signup form and an edition overview filtered by `listId`. `form.create` accepts `list` and optional `archiveAddresses` when creating a list from the newsletter's Lists screen. `mailing.archive.get` reads the reserved paths and the page. `mail_archives` (migration 0105) reserves one address per list and locale, independently of the page, and records the page's id. The page has translations in one document. Web editions use `<archive>/<slug>` under the locale prefix, including after corrections to a sent item's delivery settings. Old article and public read addresses redirect there. The archive's RSS/Atom, canonical links and sitemap use those paths; ordinary article feeds leave editions out. The published edition shows its date, the archive link while that page is published, the current list signup form and its previous and next public editions. A removed archive page leaves the editions reachable.

**The edition.** `mail_editions` (migration 0070) holds one row per locale of a send: the revision sent in that locale at that moment and the subject, HTML and text rendered from it, once, through the `EmailRenderer`. The application role may insert a row and move `delivered_through` and `completed_at`; it cannot update or delete anything else, so a correction of the article never changes what was sent, and a second send of an ordinary article is a new edition. A profile `edition` is itself one send; duplicating starts the next. The rows hold no address and no supporter id; the audit row of the command and the actor of the outbox event `mailing.edition.sent` say who sent it. The edition travels in a tenant export.

**A mail fits a phone.** Mail on an iPhone shrinks a message that is wider than the screen as a whole, and one word or address without a place to break makes it wider. A mail therefore lets words break: a plain mail written in core with `overflow-wrap:break-word` on its `<body>`, an item's mail with `word-break:break-word` on the column, because a table cell stays as wide as its longest word otherwise (`packages/render-email`). In the table under a chart only a word of eight letters or more breaks, so years and figures stay whole. That sets a limit: three series fit at 320 px and four at 390 px, but a mail with five or more is still shrunk. A browser run measures every mail it sent at 320 px when the specs are done (`apps/web/e2e/lib/mail/fits-a-phone.ts`), so a new kind of mail is covered once a flow sends it. What the gate cannot see is Outlook for Windows, which lays out with Word.

**Images drawn for a mail.** Mail shows no SVG, so a chart needs a picture (`packages/core/src/mailing/images.ts`; ADR 042 rule 2 as amended). `ensureMailImage(ctx, key, draw)` returns the stored image of one revision, locale, block and drawing, or draws and stores it once; a retry, a second worker and a test before the send get the same one. It writes, so a preview, which is a query, cannot call it, and it refuses restricted content as a mail does. `mail_images` (migration 0107) holds the row, `tenants/<tenant>/mail-images/<id>.png` the bytes; the application role may add and read a row, nothing else.

**A chart in a mail.** `emailDocument` gives each chart block its title, a PNG of the drawing alone (up to 1200 px wide, as high as the chart needs, shown at the width of the column), the table it is drawn from, the note, the source and a link to the block on the site. Image and table come from one checked `chartSpec`, in the light colours and fonts of the site (`chartDrawing`); the alternative text is the chart in words. The text part has the table only. Where the image comes from depends on what the mail is for:

| Mail                                                                        | Image                                                                           |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `mailing.edition.send`, the test mail, a welcome mail                       | stored once with `storedCharts`, at `/_mail/<id>.png` on the site's own address |
| the preview's frame in the admin (`mailing.email.get` with `drawCharts`)    | drawn for that request into the HTML as a `data:` URL; nothing is stored        |
| any other read (`mailing.email.get`, `mailing.edition.get` before the send) | none, only the table: an answer over the API or MCP stays small                 |

The fingerprint is a SHA-256 over `MAIL_CHART_VERSION` and the whole drawing (chart, language, fonts, colours). Raise that constant when the chart core, its frame or a font changes. The frame draws its own images because it is sandboxed without an origin: a request from it carries no session cookie, so a route behind the session would refuse it.

The site serves the image at `/_mail/<id>.png` (`mailImagePath`), read through `mailing.image.get`:

| Item                                                                                           | Answer                                                              |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| public in every published revision, or in its latest one when nothing is published             | `200`, `image/png`, `public, max-age=86400`, the checksum as `ETag` |
| in the trash, or restricted in a published revision (in its latest one when none is published) | `404`, `no-store`; back after a restore or when public again        |
| an unknown id, or another site's                                                               | `404`, `no-store`                                                   |

A day and not `immutable`: a withdrawn image leaves ordinary caches within a day. What a mail provider copied when the mail was opened cannot be called back. Taking an item offline keeps the image, as it keeps the item's photos. A tenant export and a backup hold every image and fail without one, because it cannot be drawn again as it was. The images do not count towards `media.storage_max_bytes`.

**One mail, each recipient's own link.** The stored mail carries `UNSUBSCRIBE_PLACEHOLDER` where the unsubscribe link goes. At delivery each recipient gets their signed link there, in the HTML and the text part, and `List-Unsubscribe` with `List-Unsubscribe-Post` in the headers (`unsubscribeLink`, RFC 8058). A recipient gets the locale they signed up in when the edition has it, else the site's default locale, else the edition's first; the signup locale is read from the supporter's own log.

**Scheduled editions (ADR 043).** `mailing.edition.schedule` plans one unsent edition at an instant with the requested locales. The site time zone determines the instant entered in the admin. On the confirmation page scheduling is the form's default action; sending now is a separate button, which the server refuses while a date or time is filled in. The worker rechecks the planner's live membership or key (including the key backing an MCP session), requires both sending and publishing capabilities, and sends the latest saved revision through the same atomic send path. A plan more than an hour late or refused leaves the edition a draft with a reason. `mailing.edition.unschedule` withdraws it before its moment; a stale job has no effect. Editing a pending edition also requires `mailing:send`. The plan and its authority are installation-local work, so a tenant export does not schedule another send on import.

**Delivery.** `send` publishes one outbox event whose id is the edition's and plans the tenant job `mailing.edition.deliver` (`packages/core/src/mailing/edition-delivery.ts`). Each run reads the next confirmed members of the list in id order after `delivered_through`, hands each to `sendOnce` under the key `mailing.edition:<supporter id>:<edition id>` on the `bulk` stream, records its place and plans itself a minute later until the list is done. So:

- only confirmed members get a message, read when their turn comes (ADR 019 rule 5): someone who unsubscribed or was erased before that gets nothing, and the claim checks the erasure register once more;
- a job that runs twice, or two workers on one job, send nothing twice: the intent row decides, as for every mail above, and an attempt without an outcome is reconciled by `mail.reconcile`, which rebuilds the message from the edition and the supporter id in the key;
- a tenant starts at most `mail.bulk_per_minute` newsletter attempts per minute, counted over all its editions (`attemptedSince`);
- bulk never delays transactional mail (ADR 010 rule 9): the outbox carries one event per edition, not one per recipient, and the job runs in the `newsletter` pool ([jobs.md](jobs.md));
- a suspended tenant, or one without `mailing.enabled`, sends nothing and is looked at again in a day.

An erasure deletes the erased supporter's edition intents by the id in their key (`applyErasures`); the other intents go with the edition's outbox event under the retention above.

| Constant                | Value | Where                                           | Why                                                                 |
| ----------------------- | ----- | ----------------------------------------------- | ------------------------------------------------------------------- |
| `mail.bulk_per_minute`  | 120   | `packages/core/src/entitlements/model.ts`       | default newsletter throughput per tenant; an entitlement per tenant |
| `EDITION_RUN_BUDGET_MS` | 3 min | `packages/core/src/mailing/edition-delivery.ts` | one run stops sending well inside the job's five-minute lease       |

A site that needs a domain of its own and has none verified starts nothing and is looked at again in a day; the [warm-up](#sending-domain) of a new domain makes a run wait an hour once the day's room is used.

## Newsletters through AhaSend

`BULK_MAILER=ahasend` sends bulk mail (newsletters, announcements to followers, welcome mails) through AhaSend (`packages/mail-ahasend`); every other mail stays with `MAILER`. The stream on the message decides (`SplitMailer`), for a send and for the lookup after it. Read in AhaSend's documentation and measured against its API on 2027-01-01, except where this section says otherwise.

| Setting                     | What                                                                                                                               |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `BULK_MAILER`               | `ahasend`; refused with `MAIL_SENDING_DOMAIN=installation`                                                                         |
| `AHASEND_ACCOUNT_ID`        | the account under which each site gets its own                                                                                     |
| `AHASEND_API_KEY`           | a key of that account with `sub-accounts:read`, `sub-accounts:write`, `sub-account-api-keys:read` and `sub-account-api-keys:write` |
| `CONNECTION_CREDENTIAL_KEY` | encrypts each site's key                                                                                                           |

**An account per site.** Adding a sending domain opens a sub-account named `mycel <tenant id>` and makes a key for it, stored encrypted in `mail_accounts` (migration 0131), outside the use case's transaction: an account that was opened exists whether or not the domain was accepted. An account by that name is used again. It stays when the site changes its domain, and when the site is removed: the installation's key may not delete accounts, so the hoster closes it at AhaSend. A plan has room for a limited number. An import opens a new one.

**The domain.** Registered with the sending type `marketing`, which AhaSend requires for newsletters through its API; its terms ask for a subdomain kept for that mail (`news.example.org`). Each registration points its DKIM records at new targets, so the records of an earlier one never verify it. Mycel asks for DKIM, SPF, DMARC and the return path, and leaves out the records for tracking, images, the unsubscribe page and inbound mail, which it does not use. A domain AhaSend paused does not verify.

**The daily limit.** AhaSend holds a new account to a number of marketing mails per rolling 24 hours, shows it only in its dashboard, lets mail above it wait and drops that after about a day. Mycel therefore starts at 100 (`MARKETING_DAILY_MAX`). Once AhaSend has raised the limit of a site's account, the hoster sets `mail.bulk_per_day` for that site, below the new limit ([platform-api.md](platform-api.md)).

**Refusals.** 401, 402, 403, 429 and "dns records are not valid" mean that nothing was sent and waiting may help; the pause after three in a row is kept per site (`SitePausingMailer`). Anything else is looked up in the listing like an attempt at TEM. No `Idempotency-Key` is sent: AhaSend would repeat a refusal for 24 hours, and refuse the retry of a newsletter because its unsubscribe link is signed anew.

**Bounces and complaints.** `mail.outcomes` reads every site's account beside TEM. A bounce counts only when AhaSend classifies it as `InvalidRecipient`, `BadDomain` or `InactiveMailbox`. A complaint is a suppression with the reason `FBL Complaint Report`; it names the address and not the mail, so it is counted at the last mail this account sent there before it.

**Measured with a real send (2027-01-01, the try server).** Gmail passes SPF, DKIM and DMARC, both for the site's own domain. A template mark in the text (`{{ name }}`, `{% if x %}`) arrives as typed, except `{{unsubscribe_url}}`: AhaSend puts its own unsubscribe link there, and Mycel does not hear of a reader who uses that one. The link and the `List-Unsubscribe` header of Mycel arrive unchanged. An address that does not exist is listed within seconds as `Bounced` with `InvalidRecipient`. The content is not kept. Who got which mail is kept for 14 days, not the 30 Mycel asks for, so a complaint that comes later finds no mail and is not counted; AhaSend itself sends nothing more to that address.

**Not proven yet**: the listing of a complaint, which no test address produces. Its tests follow AhaSend's published schema.

## Welcome series

The first automation of ADR 010 rule 10 (MY-258, `packages/core/src/mailing/automation.ts`, migration 0082): per list one series of one to five steps, each a published public page or article sent so many days (0 to 60) after a person joined the list.

| Use case                    | Needs             | Does                                                                                                   |
| --------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------ |
| `mailing.automation.list`   | `supporters:read` | every series: list, on or off, steps, how many people started it and reached each step; no addresses   |
| `mailing.automation.update` | `mailing:send`    | sets the steps and the switch of one list's series, creating it; refuses an item that cannot be mailed |
| `mailing.automation.test`   | `mailing:send`    | every mailable step of the saved series to the operator's own address at once, `[Test]` in the subject |

**Trigger.** The outbox subscriber `mailing.automation` reacts to a confirmed `newsletter.subscribed` or a `consent.given` for a list whose series is on: it starts a run (`mail_automation_runs`, one row per series and person) and plans the tenant job `mailing.automation.step` for step 0. A pending double opt-in starts nothing, and the run's primary key makes a series start once per person: leaving and joining again does not start it over. Who was a member before the series was switched on gets nothing.

**A step.** The job checks that the series is on, the step exists and the person is still a member, then in one transaction moves the run's `through` to the step and publishes `mailing.automation.due` (ids only), and plans the next step at the moment of joining plus its delay. A job that runs twice finds `through` moved and publishes nothing. The subscriber `mailing.automation.mail` renders the item's revision published at that moment in the locale the person joined in (else the site's default) and sends it with `sendOnce` on the `bulk` stream, with the recipient's unsubscribe link and RFC 8058 headers; `mail.reconcile` rebuilds it from the due event. An item that is gone, unpublished in both locales or restricted is skipped and the next step still comes; switching the series off ends every run.

**Test.** `mailing.automation.test` publishes one `mailing.automation.test_requested` per step whose item can be mailed; the subscriber `mailing.automation.test` renders it when it is sent, in the site's default locale where the item has it, and sends it on the `transactional` stream to the operator who asked, with the footer link to the plain unsubscribe page, as a newsletter test does. It starts no run and works on a series that is off.

An erasure deletes the erased supporter's runs and the intents of their due events (`applyErasures`). The series and its steps travel in a tenant export; runs do not.

## Mails about results

A team member hears what a campaign reached, how it ended and what a month brought without opening the admin ([ADR 044](../adr/044-results-from-own-data-and-arrival.md) rule 1; `packages/core/src/results/`). `results.mails` runs hourly and visits each site (`reportResults`).

**The final result.** From eight in the morning in the site's time zone `reportClosings` reports every campaign that closed on an earlier day: by hand, by the end of its window or by being archived. It marks the campaign in `result_mails` (`closing` and the campaign's id, 0108) and publishes `campaign.closing.reported` in the same transaction, with the landing page's title, the day and the answer of `campaign.result.get` (`campaignResultOf`). The mails are made from that snapshot, so every recipient and every retry states the same figures, and the mail names their day. A campaign that takes part again loses its row and is reported after its next closing; one that reopens on the day it closed is never reported. What closed more than seven days ago, or counted nobody, is marked without a mail.

**A milestone.** `reportMilestones` compares what each campaign counts (the public count: people, or a fundraiser's paid money) with the milestones and the target of its goal, and publishes `campaign.milestone.reached` with the step, the next one and the same answer without its course. It marks `milestone` and `<campaign>:<step>`. A visit figure is never read for it (ADR 044 rule 10).

- **Once per step.** The row stays, so a count that drops and climbs again is no second mail. When one run finds several steps reached, the mail is about the highest and the others are marked.
- **No old steps.** A step is reported when the count of seven days ago was still under it, by the dates of the acts; otherwise it is marked without a mail. That covers steps from before this mail existed, imported acts and a long suspension. A starting count has no date and counts as old.
- **A moved goal is no milestone.** `campaign.update` marks the steps that a new goal or starting count puts under the count. A campaign that never opened is not looked at; one that closed still is, for what its last hour or a late payment brought.

**The month.** From eight in the morning of the first day, in the site's time zone, `reportMonth` reports the calendar month before, marks `month` and `YYYY-MM` and publishes `tenant.month.reported`. When the first morning was missed it still does so within seven days of the month's end.

- **What is in it.** Every campaign that counted something or gave money back, also an archived one, with `campaign.result.get` for the days of that month; every list somebody joined or left, by the rule of `supporter.activity.get` (`peoplePerList`: one person once per list); and the month of `donation.summary.get` (`donationSummaryOf`): money received and returned, recurring gifts and memberships started and stopped. Totals beside them are of the day of the report.
- **What came in and went.** Someone who withdrew from a campaign is no longer in its count, so a campaign shows no withdrawals; a list shows who left. A gift to a campaign is under the campaign and in the money received, and the mail says so.
- **Nothing happened.** The month is marked and no mail is made. An act that arrives later with a date in that month does not change that.

For all three mails:

- **Once.** The primary key of `result_mails` lets one of two workers through; `mail_sends` holds one intent per member and report.
- **No backlog.** A suspended site reports nothing, and what it missed for longer than a week stays unreported.
- **Who.** Every member with a verified address and `content:read` who did not switch the mail off; read again when each mail is made. The period and the best step of a final result, and every figure of the month, are in it only with the right to their source: `supporters:read` for people and lists, `donations:read` for a fundraiser and for money. A member who may read nothing in a month's report gets no mail.
- **The course as bars.** The final result and the month show a campaign's course as one bar per step, as on the result screen (`courseBars`; the month for the five campaigns that counted most). The bars are table cells in the HTML part, not an image: they show with images switched off, and there is no address that would open to anyone what `supporters:read` or `donations:read` guards. A step that gave back more than it received hangs under the line. There are none when fewer than two steps counted something. The words stay complete without them, and the text part has the words only.
- **Switching off** is per member and per site: `tenant.result_mail.get` and `tenant.result_mail.update` (operators only), on `/admin/<tenant>/profiel`. `tenant_memberships.result_mails_off` keeps what is off, so a new kind of mail is on for everybody; it is not exported.
- **Language**: the member's own for the admin, else the site's default. Transactional stream, and no `mailing.enabled`: it goes to the team, not to a list.

## Follow a section or a podcast

The second automation of ADR 010 rule 10 (`packages/core/src/mailing/follow.ts`, migrations 0097, 0126 and 0133): a section or a podcast names a signup form, and the confirmed members of that form's list hear of each new article in the section or each new episode of the podcast. The three use cases take either a `sectionId` or a `podcastId`. An article in several sections is announced to the followers of each.

| Use case                | Needs             | Does                                                                                                                                      |
| ----------------------- | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `mailing.follow.list`   | `supporters:read` | per followed section or podcast: form, list, on or off and since when, confirmed followers, the latest announcement or skip; no addresses |
| `mailing.follow.update` | `mailing:send`    | names the signup form and switches announcements on or off; refuses an unknown section or podcast and any other form kind                 |
| `mailing.follow.test`   | `mailing:send`    | the announcement of one published article to the operator's own address, `[Test]` in the subject; records nothing                         |

**Trigger.** Every route that publishes (the use cases, the `content.publish` job, a bulk run) publishes `content.item.first_published` (item id, locale, `firstPublishedAt`) when a locale gets its first publication. The outbox subscriber `mailing.follow` locks the article, reads the podcast and the sections of that locale's published revision and their follows, and announces to each when its follow is on, the first publication is strictly after `enabled_since`, the form is still a signup form and at least one published locale of the article is public and in that section or an episode of that podcast. News about a podcast is not announced to its followers, and neither is an episode that appears while the podcast is off.

**Once.** `mail_follow_announcements` and `mail_podcast_follow_announcements` have one row per article and section, and one per episode. The subscriber stops when either names the article, and inserts its rows before it stores the editions, in the same transaction, so a correction, a republication, a translation published later, a section added later and a trigger handled twice send nothing. Switching off and on again sets `enabled_since` anew: nothing published while it was off is announced. An import that keeps an older `firstPublishedAt` (#530) is never announced.

**Several followed at once.** An article in several followed sections, or an episode that stands in one, is announced to every list in that one transaction, each by an edition of its own: the podcast's first, then the sections in the editor's order. Each edition names the lists told before it in `mail_editions.except_list`: its count and its delivery leave out the confirmed members of those lists, so nobody gets two mails. When nobody is left, because two sections use one form for example, that section has no announcement. A list whose announcement was skipped was not told, so it is not left out. Each edition counts the recipients of the ones before it against `mail.monthly_max`.

**The mail.** Per public published locale in the section: the article's hero image, title and lead, then a panel "Nieuw in {section}" with one button to the article ("Bekijk de aflevering" for the media profile, else "Lees het artikel"); subject `{section}: {title}`. To a podcast's followers the panel says "Nieuwe aflevering van {podcast}", the button "Naar de aflevering" and the subject names the podcast. It is stored as an edition (`storeEdition`, the same function `mailing.edition.send` uses) and delivered by `mailing.edition.deliver`: throughput, each recipient's unsubscribe link and RFC 8058 headers, locale choice, `mail.reconcile` and erasure are the newsletter's. The article's list of editions shows it.

**Skips.** An empty list records `no_recipients`, a send past `mail.monthly_max` records `monthly_limit`; neither stores an edition, and neither is tried again. `mailing.follow.list` shows the latest.

The tables hold no person and travel in a tenant export, the announcements too, so an imported site does not announce an article twice.

**On the site and in the admin.** While a follow is on, `content.public_section.get` and `content.public_podcast.get` name its form (`follow.formId` of the section or podcast; null when off or when the site has no mailing), so the site, the API and MCP offer the same way to follow. The page of the section or podcast renders that form as an ordinary form block under the subscription links ("Volg per mail") and is then served `no-store` without an ETag, like any page with a form; the post goes to that page's own route through the shared public form post and thanks on the same page (`apps/web/src/lib/server/public/forms/follow-form.ts`). The admin's screens of a section and of a podcast have a panel "Volgen per mail" below their own form, with forms of its own: the signup form, the switch (switching on asks once more, naming the list) and a test to yourself. It shows only with `supporters:read` and mailing on; without `mailing:send` it reads only.
