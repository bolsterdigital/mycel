// Forms use cases. `form.submit` is the public entry point: anonymous principals carry only
// `forms:write`, so this handler must never reveal anything beyond the outcome of the attempt.

import { z } from 'zod';
import { notFound } from '../errors.js';
import { requireEntitled, enforcedLimit, withinLimit } from '../entitlements/guards.js';
import { defineUseCase } from '../registry.js';
import {
  PARTICIPATION_REQUESTED,
  type NewsletterSubscribedProps,
  type ParticipationRequestedProps,
} from './events.js';
import { assertRegistrationOpen } from '../content/registration/registration.js';
import { participationFor } from '../campaigns/service.js';
import {
  FormDefinition,
  JOINING_KINDS,
  SubmitInput,
  SubmitResult,
  donationAmountField,
  type FormField,
} from './model.js';
import { startDonation } from '../money/service.js';
import { startSubscription } from '../money/subscriptions.js';
import { membershipOf } from '../money/membership.js';
import { membershipPayable } from '../money/readiness.js';
import { TierPrices, sellable } from '../content/access/model.js';
import '../content/ports.js';
import { pickAny } from '../i18n/locale.js';
import { MAX_AMOUNT, MIN_AMOUNT } from '../money/model.js';
import { UseCaseError } from '../errors.js';
import { t } from '../i18n/index.js';
import { ProofChallenge, checkProof, issueProofChallenge } from './proof.js';
import {
  CONFIRMATION_COOLDOWN_SECONDS,
  confirmationCooldownKey,
  RATE_LIMITS,
  checkStartedToken,
  issueStartedToken,
} from './spam.js';
import './ports.js';
import { acceptArrival } from '../analytics/arrival.js';
import { pinFormFeeds } from './feed/delivery.js';
import { planFormMail } from './mail-planning.js';
import { chosenInterval, evaluateFields } from './fields.js';
import { hashInput } from '../audit/model.js';
import { exampleId } from '../util/ids.js';

export const getForm = defineUseCase({
  name: 'form.get',
  kind: 'query',
  description:
    'Get a form definition by id, plus a fresh signed timing token and proof-of-work challenge for rendering it publicly. A membership form also gets `membership`: the name of the tier it sells and its prices per interval in minor units, which the form offers to choose from, and `payable`: whether a payment can start now (while it is false the page shows the prices and no fields); null when the tier sells nothing now.',
  requires: 'forms:read',
  input: z.object({ id: z.string().guid() }),
  output: z.object({
    form: FormDefinition,
    startedToken: z.string(),
    proof: ProofChallenge,
    version: z.string(),
    membership: z
      .object({
        name: z.record(z.string(), z.string()),
        prices: TierPrices,
        payable: z.boolean(),
      })
      .nullable()
      .optional(),
  }),
  resource: { uriTemplate: 'mycel://forms/{id}' },
  examples: [{ input: { id: exampleId(0xf000) } }],
  async handler(ctx, { id }) {
    const form = await ctx.forms.findById(id);
    if (!form) throw notFound('form', `the id "${id}"`);
    const now = ctx.clock.now();
    // What a membership form sells, read with the form: a visitor reads no tier otherwise.
    const tier = form.tierId ? await ctx.accessTiers.get(form.tierId) : null;
    return {
      form,
      ...(form.kind === 'membership'
        ? {
            membership:
              tier && sellable(tier)
                ? {
                    name: { ...tier.name } as Record<string, string>,
                    prices: tier.prices,
                    payable: await membershipPayable(ctx),
                  }
                : null,
          }
        : {}),
      version: await hashInput(ctx.inputHasher, {
        domain: 'form-definition-v1',
        tenantId: ctx.principal.tenantId,
        form,
      }),
      startedToken: await issueStartedToken(ctx.signer, id, now),
      proof: await issueProofChallenge(ctx.signer, id, now),
    };
  },
});

/** Legacy validation entry point; the submission path also retains evaluation decisions. */
export function validateValues(
  fields: readonly FormField[],
  raw: Parameters<typeof evaluateFields>[1]
) {
  const { values, email, errors } = evaluateFields(fields, raw);
  return { values, email, errors };
}

export const submitForm = defineUseCase({
  name: 'form.submit',
  kind: 'command',
  description:
    'Submit a form. Stores the submission and, with consent, publishes newsletter.subscribed; a form bound to a campaign also needs that campaign open (else the error campaign.closed) and mails a confirmation that makes the signature count; a form an event page registers with is refused once that closes (event.registration-closed). A donation form also needs `returnUrl` (with `{token}`), starts the payment and answers with the `checkoutUrl` where the visitor pays; when its amount field offers `intervals`, `<amount>-interval` (`once`, `month`, `year`) chooses one, and monthly or yearly starts a subscription whose first payment leaves a mandate. Returns accepted, invalid (field errors as i18n keys) or rejected (spam defence).',
  requires: 'forms:write',
  consumes: 'supporters.max',
  input: SubmitInput,
  output: SubmitResult,
  examples: [
    {
      input: {
        formId: exampleId(0xf000),
        values: { email: 'a@example.org', consent: true },
        locale: 'nl',
      },
      note: 'An authenticated integration; anonymous callers also send `spam.startedToken`.',
    },
  ],
  async handler(ctx, input): Promise<SubmitResult> {
    const { principal, clock } = ctx;
    const now = clock.now();
    const form = await ctx.forms.findById(input.formId);
    if (!form) throw notFound('form', `the id "${input.formId}"`);
    // A closed campaign refuses before the proof cooldown and rate-limit hits below, which the
    // refusal's throw would otherwise roll back. Unlocked, so only an early answer: the read
    // under the share lock further down decides (ADR 033 rule 3).
    await participationFor(ctx, form, input.locale, now, { lock: false });
    // An event decides the same way; its closing is a time in a published revision, so one read
    // is enough.
    await assertRegistrationOpen(ctx, form.id, input.locale);

    // One log line per refusal with a fixed reason, never the address, IP hash or token (house
    // rule 7: fail visibly for us, silently for the bot); tenant and request id come from the
    // log context. The public `reason` is coarser: honeypot and a bad token are both `spam`.
    const reject = (
      why:
        | 'honeypot'
        | 'token-invalid'
        | 'too-fast'
        | 'proof-invalid'
        | 'ip-limited'
        | 'recipient-limited'
    ): SubmitResult => {
      ctx.log.info('form.submit.rejected', { formId: form.id, reason: why });
      const reason =
        why === 'honeypot' || why === 'token-invalid' || why === 'proof-invalid'
          ? 'spam'
          : why === 'ip-limited'
            ? 'rate-limited'
            : why;
      return {
        status: 'rejected',
        reason,
        message:
          reason === 'too-fast' || reason === 'rate-limited' ? `forms.rejected.${reason}` : '',
      };
    };

    // Honeypot, timing and proof apply to the public. Authenticated integrations (API key, agent)
    // are trusted callers and still pass the rate limits below. A post without the honeypot
    // field is not from our form (checklist rule 8 of `formulieren-en-mail`); a post without a
    // proof is, from a browser without JavaScript, and takes the stricter bucket below.
    const anonymous = principal.actor.kind === 'anonymous';
    let unproven = false;
    if (anonymous) {
      if (input.spam?.honeypot === undefined || input.spam.honeypot !== '')
        return reject('honeypot');
      const timing = await checkStartedToken(
        ctx.signer,
        input.spam.startedToken,
        form.id,
        form.minFillSeconds,
        now
      );
      if (timing === 'invalid') return reject('token-invalid');
      if (timing === 'too-fast') return reject('too-fast');
      const proof = await checkProof(ctx.signer, input.spam.proof, form.id, now);
      if (proof.kind === 'invalid') return reject('proof-invalid');
      // One use per solution, for as long as the challenge lives. The cooldown is the same
      // primitive as the recipient's, so two posts of one solution at once count as two.
      if (
        proof.kind === 'ok' &&
        !(await ctx.rateLimits.cooldown(`forms.proof:${proof.challenge}`, 24 * 3600))
      )
        return reject('proof-invalid');
      unproven = proof.kind === 'absent';
    }

    const ipHash = principal.actor.kind === 'anonymous' ? principal.actor.ipHash : undefined;
    if (ipHash && !(await ctx.rateLimits.hit(`form.submit:ip:${ipHash}`, RATE_LIMITS.perIp)))
      return reject('ip-limited');
    if (unproven) {
      ctx.log.info('form.submit.unproven', { formId: form.id });
      if (
        ipHash &&
        !(await ctx.rateLimits.hit(`form.submit:unproven:${ipHash}`, RATE_LIMITS.perIpUnproven))
      )
        return reject('ip-limited');
    }

    const version = await hashInput(ctx.inputHasher, {
      domain: 'form-definition-v1',
      tenantId: principal.tenantId,
      form,
    });
    if (input.formVersion && input.formVersion !== version)
      return {
        status: 'invalid',
        errors: [{ field: form.fields[0]!.name, message: 'forms.error.version' }],
      };
    const evaluated = evaluateFields(form.fields, input.values);
    const { values, email, errors, consent, activeFieldIds, requiredFieldIds, discardedFieldIds } =
      evaluated;
    if (errors.length) return { status: 'invalid', errors };
    // The gift in cents, within what one payment may move; refused before anything is stored.
    const amountField = form.kind === 'donation' ? donationAmountField(form) : undefined;
    const cents = amountField ? Math.round(Number(values[amountField.name]) * 100) : 0;
    if (amountField && (cents < MIN_AMOUNT || cents > MAX_AMOUNT))
      return {
        status: 'invalid',
        errors: [{ field: amountField.name, message: 'forms.error.donation-amount' }],
      };
    // Once, or monthly or yearly by mandate (MY-254): only an interval the field offers.
    const interval =
      amountField && amountField.type === 'amount'
        ? chosenInterval(amountField, input.values)
        : 'once';
    if (!interval)
      return {
        status: 'invalid',
        errors: [{ field: amountField!.name, message: 'forms.error.value' }],
      };
    // What the visitor pays: a donation's gift, or the price of the membership they chose
    // (MY-254 PR 4), which the tier sets and the visitor never types.
    const membership =
      form.kind === 'membership' ? await membershipOf(ctx, form, input.values) : null;
    if (membership && 'invalid' in membership)
      return {
        status: 'invalid',
        errors: [{ field: form.fields[0]!.name, message: 'forms.error.value' }],
      };
    const gift = amountField
      ? { cents, interval }
      : membership
        ? { cents: membership.price, interval: membership.interval }
        : undefined;
    type Gift = NonNullable<typeof gift>;
    // A subscription without an address could not be found again to erase or to manage
    // (review of MY-254 PR 1); every form requires one today, this keeps it so if that ever changes.
    if (gift && gift.interval !== 'once' && !email) {
      const field = form.fields.find((f) => f.type === 'email');
      return {
        status: 'invalid',
        errors: [{ field: field?.name ?? form.fields[0]!.name, message: 'forms.error.required' }],
      };
    }
    // A site that cannot take a gift says so before anything is counted or stored.
    if (gift) {
      requireEntitled(principal, 'donations.enabled');
      if (!ctx.paymentProvider)
        throw new UseCaseError('conflict', 'no payment provider is configured');
    }
    if (gift && !input.returnUrl)
      throw new UseCaseError('invalid_input', 'a donation form needs returnUrl', [
        { path: 'returnUrl', message: 'donation.return-url.token-missing' },
      ]);
    // An accepted donation opens its checkout after the submission is stored (the payment names
    // it), in this transaction: a provider that does not answer rolls the submission back too.
    // A fundraiser's form gives the payment its campaign, decided under the share lock below.
    let fundraiserId: string | undefined;
    // The arrival comes last, when the submission and the payment it opened are both stored.
    const accept = async (): Promise<SubmitResult> => {
      const accepted = gift
        ? await openGift(gift)
        : ({ status: 'accepted', submissionId } as const);
      const arrival = await acceptArrival(ctx, input.arrival);
      if (arrival) await ctx.arrivals.record(submissionId, arrival);
      return accepted;
    };
    const openGift = async (gift: Gift): Promise<SubmitResult> => {
      const start = {
        amount: gift.cents,
        currency: 'EUR',
        locale: input.locale,
        returnUrl: input.returnUrl!,
        submissionId,
        campaignId: fundraiserId,
      };
      const { checkoutUrl, token } =
        gift.interval === 'once'
          ? await startDonation(ctx, {
              ...start,
              description: t(input.locale, 'forms.donation.description'),
            })
          : await startSubscription(ctx, {
              ...start,
              interval: gift.interval,
              email,
              ...(membership && !('invalid' in membership)
                ? {
                    membership: { tierId: membership.tierId, priceVersion: membership.version },
                    description: t(input.locale, `forms.membership.description.${gift.interval}`, {
                      tier: pickAny(membership.name, input.locale) ?? membership.slug,
                    }).slice(0, 140),
                  }
                : {
                    description: t(input.locale, `forms.donation.description.${gift.interval}`),
                  }),
            });
      return { status: 'accepted', submissionId, checkoutUrl, token };
    };

    const submissionId = ctx.ids.next();
    const submission: import('./model.js').Submission = {
      id: submissionId,
      formId: form.id,
      values,
      locale: input.locale,
      pageUrl: input.pageUrl ?? null,
      ipHash: ipHash ?? null,
      createdAt: now,
      list: form.list,
      consentTextVersion: form.consentTextVersion,
      confirmedAt: null,
      participationConfirmedAt: null,
      nameConsent: null,
      evaluation: {
        version,
        definition: form,
        activeFieldIds,
        requiredFieldIds,
        discardedFieldIds,
      },
    };
    submission.evaluation!.feedActions = await pinFormFeeds(ctx, submission);
    const configuredFeeds = (await ctx.formFeeds.get()).value.feeds;
    const externalOwner = configuredFeeds.some(
      (f) => f.enabled && f.scope === form.list && f.confirmationOwner === 'external'
    );
    const externalConsent =
      externalOwner ||
      !!submission.evaluation!.feedActions?.some((p) => p.feed.confirmationOwner === 'external');
    if (
      consent &&
      externalOwner &&
      !submission.evaluation!.feedActions.some((p) => p.feed.confirmationOwner === 'external')
    )
      return { status: 'rejected', reason: 'unavailable', message: 'forms.rejected.unavailable' };
    // ADR 015 rule 3: only a new address grows the supporter count. The projection exists only
    // after the outbox ingest, so the seat is reserved here and released by ingest
    // (`ctx.admissions`, TODO #16). The lock comes first and ingest takes the same lock before
    // it releases, so a projection cannot land between this check and the reservation and leave
    // a seat taken for the whole admission window.
    await ctx.supporters.lock(email);
    await ctx.admissions.lock();
    // ADR 033 rule 3: a campaign's form takes part only while the campaign accepts, decided here
    // under its share lock, whatever the page showed. After the supporter and admission locks,
    // the order ingest and erasure take them in. A campaign that closed since the early check
    // throws here and so also rolls back the rate limit hits above; the campaign state is public,
    // so a probe learns nothing.
    const bound = await participationFor(ctx, form, input.locale, now);
    // A fundraiser's participation is the paid payment (rule 8, amendment 2026-11-17): no
    // signature to confirm, so no confirmation mail, participation row or supporter seat here; the
    // gift takes the path of any donation and names the campaign.
    if (bound?.kind === 'fundraiser') fundraiserId = bound.id;
    const campaign = bound?.kind === 'fundraiser' ? null : bound;
    if (campaign) submission.evaluation!.campaignId = campaign.id;
    // A first name may show beside an act of a campaign only, a gift included (ADR 049 rule 4).
    if (bound && evaluated.nameConsent)
      submission.nameConsent = { ...evaluated.nameConsent, formVersion: version };
    const joins = consent && JOINING_KINDS.includes(form.kind);

    // One mail per address per form per day, whoever typed the address. A signup exists for its
    // confirmation mail, so the cooldown refuses it whole, also without consent: an exception for
    // that would tell the two apart. A contact message or a registration (`!JOINING_KINDS`) is
    // worth keeping by itself and may change within the day, so there the cooldown holds back
    // only the receipt. A gift without consent takes no cooldown: someone may give twice in a day.
    // After the tenant lock, which already serialises submissions; the adapter's own lock makes
    // the primitive safe without it. A refusal writes nothing: no submission, no event, no seat.
    // A confirmation that provably never left lifts it (`allowNewSignup`, mailing/confirmation.ts).
    const mayMailVisitor =
      (!!gift && !joins) ||
      (await ctx.rateLimits.cooldown(
        await confirmationCooldownKey(principal.tenantId, form.id, email),
        CONFIRMATION_COOLDOWN_SECONDS
      ));
    if (!mayMailVisitor && (campaign || JOINING_KINDS.includes(form.kind)))
      return reject('recipient-limited');

    // A donor gives their address to give: it becomes a supporter when the payment settles.
    if (joins || campaign || gift) {
      const lifecycleId = await ctx.erasures.admit(email, submissionId, now);
      if (lifecycleId === null)
        return { status: 'rejected', reason: 'unavailable', message: 'forms.rejected.unavailable' };
      if (lifecycleId) submission.evaluation!.supporterLifecycleId = lifecycleId;
    }
    const mailPlan = await planFormMail(ctx, submission, email, mayMailVisitor);
    submission.evaluation!.mailActions = mailPlan.pins;
    if (mailPlan.confirmation && mailPlan.confirmationVersion)
      submission.evaluation!.confirmationMail = {
        version: mailPlan.confirmationVersion,
        copy: mailPlan.confirmation,
      };
    for (const event of mailPlan.events)
      await ctx.events.publish({
        ...event,
        props: {
          ...event.props,
          supporterLifecycleId: submission.evaluation!.supporterLifecycleId,
        },
      });

    // A receipt is not marketing permission. Inactive or unchecked consent creates no signup,
    // no admission seat and no confirmation mail, even if a browser forged its checkbox value;
    // a campaign's form still mails the confirmation that makes the signature count, with no list.
    if (!joins && !campaign) {
      await ctx.submissions.insert(submission);
      return accept();
    }

    const holder = await ctx.supporters.getProjection(email);
    const liveHolder = holder && (await ctx.erasures.allows(email, holder.id));
    if (!liveHolder && !(await ctx.admissions.pending(email))) {
      // Above a soft limit nothing is counted, since nothing is refused; the seat is still
      // reserved, so the count is right the day the limit is hard again.
      const max = enforcedLimit(ctx.principal, 'supporters.max');
      if (Number.isFinite(max)) withinLimit(ctx, 'supporters.max', await ctx.admissions.count(max));
      await ctx.admissions.reserve(email);
    }

    await ctx.submissions.insert(submission);

    const confirmationProps = mailPlan.confirmation
      ? {
          confirmationCopy: mailPlan.confirmation,
          confirmationVersion: mailPlan.confirmationVersion,
        }
      : {};
    // The participation confirmation rides on the consent confirmation when Mycel owns that one;
    // otherwise it gets its own link, which confirms the address for the campaign and nothing else.
    if (campaign && !(joins && !externalConsent)) {
      const requested: ParticipationRequestedProps = {
        email,
        supporterLifecycleId: submission.evaluation!.supporterLifecycleId,
        list: form.list,
        formId: form.id,
        submissionId,
        campaignId: campaign.id,
        locale: input.locale,
        pageUrl: input.pageUrl ?? null,
        consentTextVersion: form.consentTextVersion,
        confirmed: false,
      };
      await ctx.events.publish({
        id: ctx.ids.next(),
        type: PARTICIPATION_REQUESTED,
        tenantId: principal.tenantId,
        occurredAt: now,
        actor: principal.actor,
        props: { ...requested, formVersion: version, ...confirmationProps },
      });
    }
    if (!joins) return accept();

    const props: NewsletterSubscribedProps = {
      email,
      supporterLifecycleId: submission.evaluation!.supporterLifecycleId,
      list: form.list,
      formId: form.id,
      submissionId,
      locale: input.locale,
      pageUrl: input.pageUrl ?? null,
      consentTextVersion: form.consentTextVersion,
      confirmed: false,
    };
    await ctx.events.publish({
      id: ctx.ids.next(),
      type: 'newsletter.subscribed',
      tenantId: principal.tenantId,
      occurredAt: now,
      actor: principal.actor,
      props: {
        ...props,
        formVersion: version,
        ...confirmationProps,
      },
    });
    return accept();
  },
});
