// Form authoring is a registry surface, rather than a privileged database write in an admin
// route. Live changes require publishing permission and preserve pinned submission history.
import { z } from 'zod';
import { localized, t } from '../i18n/index.js';
import { defineUseCase } from '../registry.js';
import { can } from '../principal.js';
import { notFound, UseCaseError } from '../errors.js';
import { exampleId } from '../util/ids.js';
import { iso } from '../util/date.js';
import { canonicalJson } from '../util/canonical-json.js';
import { hashInput } from '../audit/model.js';
import { FormDefinition, FormKind, JOINING_KINDS, parseFormDefinition } from './model.js';
import { validMailPredicate } from './mail-model.js';
import { resolveFormMail } from './mail-templates.js';
import '../campaigns/ports.js';
import '../content/ports.js';
import type { TransactionContext } from '../ports.js';
import { validFeed } from './feed/rules.js';
import {
  ArchiveAddresses,
  ensureArchiveAddresses,
  ensureArchivePage,
  requireArchiveEntitlements,
} from '../mailing/archive.js';

export const listForms = defineUseCase({
  name: 'form.list',
  kind: 'query',
  requires: 'content:write',
  description: 'List the site form definitions for authoring; no recipient or submission data.',
  input: z.object({}).strict(),
  output: z.object({
    forms: z.array(FormDefinition.safeExtend({ updatedAt: z.iso.datetime().nullable() })),
  }),
  examples: [{ input: {} }],
  handler: async (ctx) => ({
    forms: (await ctx.forms.list()).map(({ updatedAt, ...form }) => ({
      ...form,
      updatedAt: iso(updatedAt),
    })),
  }),
});
export const getFormForAuthoring = defineUseCase({
  name: 'form.authoring.get',
  kind: 'query',
  requires: 'content:write',
  description:
    'Read a form and its save fingerprint for authoring, without a public timing token or challenge.',
  input: z.object({ id: z.string().guid() }).strict(),
  output: z.object({
    form: FormDefinition,
    version: z.string(),
    /** The campaign this form is bound to: only such a form may ask to show a name (ADR 049). */
    campaignId: z.string().guid().nullable(),
  }),
  examples: [{ input: { id: exampleId(0xf000) } }],
  async handler(ctx, { id }) {
    const form = await ctx.forms.findById(id);
    if (!form) throw notFound('form');
    return {
      form,
      version: await hashInput(ctx.inputHasher, {
        domain: 'form-definition-v1',
        tenantId: ctx.principal.tenantId,
        form,
      }),
      campaignId: (await ctx.campaigns.byForm(id))?.id ?? null,
    };
  },
});
export const createForm = defineUseCase({
  name: 'form.create',
  kind: 'command',
  requires: 'content:write',
  consumes: null,
  description:
    'Create an unplaced form; signup, petition, donation and membership creation also require publishing permission. A donation form starts with an e-mail field, amounts to choose from and an optional consent. A membership form needs `tierId`, a paid access tier: the visitor picks an interval the tier has a price for. `other` is for a form no other kind describes; it behaves as `contact`. A new signup list creates a draft archive; `archiveAddresses` explicitly creates a new list with optional locale addresses. Never create send actions.',
  input: z
    .object({
      kind: FormKind,
      list: FormDefinition.shape.list.optional(),
      archiveAddresses: ArchiveAddresses.optional(),
      tierId: z.string().guid().optional(),
      name: localized(z.string().trim().min(1).max(200)).optional(),
    })
    .strict(),
  output: FormDefinition,
  examples: [
    { input: { kind: 'contact' } },
    { input: { kind: 'contact', name: { en: 'Contact our team' } } },
  ],
  async handler(ctx, { kind, tierId, name, list, archiveAddresses }) {
    if (JOINING_KINDS.includes(kind) && !can(ctx.principal, 'content:publish'))
      throw new UseCaseError('forbidden', 'publishing permission required');
    if (kind === 'membership' || tierId !== undefined)
      await assertMembershipTier(ctx, kind, tierId);
    const form = parseFormDefinition({
      id: ctx.ids.next(),
      kind,
      ...(name ? { name } : {}),
      ...(kind === 'membership' ? { tierId } : {}),
      list: list ?? 'news',
      consentTextVersion: 'v1',
      // The button names what the visitor does: "Send" on a petition reads like a contact form.
      submitLabel: Object.fromEntries(
        ['en', 'nl'].map((l) => [
          l,
          t(
            l,
            kind === 'petition'
              ? 'forms.default.petitionSubmit'
              : kind === 'donation'
                ? 'forms.default.donationSubmit'
                : kind === 'membership'
                  ? 'forms.default.membershipSubmit'
                  : kind === 'signup'
                    ? 'forms.default.signupSubmit'
                    : kind === 'rsvp'
                      ? 'forms.default.rsvpSubmit'
                      : 'forms.default.submit'
          ),
        ])
      ),
      thankYou: Object.fromEntries(
        ['en', 'nl'].map((l) => [
          l,
          t(
            l,
            // A signature is not a subscription (ADR 033 rule 7), so its thanks says so.
            kind === 'petition'
              ? 'forms.default.petitionThanks'
              : kind === 'donation' || kind === 'membership'
                ? 'forms.default.donationThanks'
                : kind === 'signup'
                  ? 'forms.default.signupThanks'
                  : 'forms.default.thankYou'
          ),
        ])
      ),
      fields: [
        // The gift first: it is what the visitor came to choose.
        ...(kind === 'donation'
          ? [
              {
                id: 'amount',
                name: 'amount',
                type: 'amount',
                required: true,
                min: 1,
                max: 50_000,
                presets: [10, 25, 50],
                custom: true,
                label: Object.fromEntries(
                  ['en', 'nl'].map((l) => [l, t(l, 'forms.default.donationAmount')])
                ),
              },
            ]
          : []),
        {
          id: 'email',
          name: 'email',
          type: 'email',
          required: true,
          label: Object.fromEntries(['en', 'nl'].map((l) => [l, t(l, 'forms.default.email')])),
        },
        ...(kind === 'signup' || kind === 'petition' || kind === 'donation' || kind === 'membership'
          ? [
              {
                id: 'consent',
                name: 'consent',
                type: 'consent',
                // A signature is not mail consent (ADR 033 rule 7): a petition asks, a signup
                // is the subscription itself and needs the tick.
                required: kind === 'signup',
                label: Object.fromEntries(
                  ['en', 'nl'].map((l) => [l, t(l, 'forms.default.consent')])
                ),
              },
            ]
          : []),
      ],
    });
    if (archiveAddresses !== undefined) {
      requireArchiveEntitlements(ctx.principal);
      if (kind !== 'signup' || !list)
        throw new UseCaseError(
          'invalid_input',
          'a newsletter list needs a signup form and a scope'
        );
      await ctx.mailArchives.lock();
      if (
        (await ctx.mailArchives.forList(list)).length ||
        (await ctx.forms.list()).some((f) => f.kind === 'signup' && f.list === list)
      )
        throw new UseCaseError('conflict', 'newsletter list already exists');
      await ensureArchiveAddresses(ctx, list, [], archiveAddresses);
    }
    await ctx.forms.insert(form);
    await ensureArchivePage(ctx, form, archiveAddresses);
    return form;
  },
});
/**
 * A membership form sells one paid tier of this site (MY-254 PR 4); any other kind names none.
 * Prices may still be missing: until the tier has one, the form takes no member (`form.submit`).
 */
async function assertMembershipTier(
  ctx: TransactionContext,
  kind: FormKind,
  tierId: string | undefined
): Promise<void> {
  const tier = tierId ? await ctx.accessTiers.get(tierId) : null;
  if (kind !== 'membership' || !tier || tier.kind !== 'paid')
    throw new UseCaseError('invalid_input', 'a membership form sells one paid tier', [
      { path: 'tierId', message: 'forms.membership.needs-tier' },
    ]);
}

export const updateForm = defineUseCase({
  name: 'form.update',
  kind: 'command',
  requires: 'content:write',
  description:
    'Save a live form against its fingerprint; refuse broken configured actions and feeds.',
  input: z.object({ baseVersion: z.string().min(1), value: FormDefinition }).strict(),
  output: FormDefinition,
  examples: [
    {
      input: {
        baseVersion: 'v1',
        value: {
          id: exampleId(0xf000),
          kind: 'contact',
          list: 'news',
          consentTextVersion: 'v1',
          minFillSeconds: 3,
          submitLabel: { en: 'Send' },
          thankYou: { en: 'Thanks' },
          fields: [
            { id: 'email', name: 'email', type: 'email', required: true, label: { en: 'Email' } },
          ],
        },
      },
    },
  ],
  async handler(ctx, { baseVersion, value }) {
    const base = await ctx.forms.lock(value.id);
    if (!base) throw notFound('form');
    const version = await hashInput(ctx.inputHasher, {
      domain: 'form-definition-v1',
      tenantId: ctx.principal.tenantId,
      form: base,
    });
    if (version !== baseVersion) throw new UseCaseError('conflict', 'form version changed');
    if (!can(ctx.principal, 'content:publish'))
      throw new UseCaseError('forbidden', 'publishing permission required');
    // ADR 033 rule 3: a campaign's form keeps the kind of its campaign. Read after the form's
    // lock, which binding takes too, so a concurrent bind sees this kind or waits for it.
    const campaign = await ctx.campaigns.byForm(value.id);
    if (!campaign && value.fields.some((f) => f.type === 'name-consent'))
      throw new UseCaseError('invalid_input', 'forms.name-consent.campaign-only', [
        { path: 'value.fields', message: 'forms.name-consent.campaign-only' },
      ]);
    if (value.kind !== base.kind && campaign)
      throw new UseCaseError('conflict', 'campaign.form.kind-locked', [
        { path: 'value.kind', message: 'campaign.form.kind-locked' },
      ]);
    const parsed = parseFormDefinition(value);
    if (parsed.kind === 'membership') await assertMembershipTier(ctx, parsed.kind, parsed.tierId);
    const mail = (await ctx.formMail.get()).value;
    const config = mail.forms.find((f) => f.formId === value.id);
    for (const action of config?.actions ?? []) {
      if (!validMailPredicate(parsed, action))
        throw new UseCaseError('invalid_input', 'invalid mail condition');
      for (const locale of Object.keys(parsed.thankYou))
        resolveFormMail(mail, action.template, parsed, locale, {}, action.kind, true);
    }
    if (config?.confirmation)
      for (const locale of Object.keys(parsed.thankYou))
        resolveFormMail(mail, config.confirmation, parsed, locale, {}, 'confirmation', true);
    if (
      (await ctx.formFeeds.get()).value.feeds.some(
        (f) => f.formId === value.id && !validFeed(parsed, f)
      )
    )
      throw new UseCaseError('invalid_input', 'invalid feed reference');
    // A no-op on a locked definition must preserve its last real edit, including unknown dates.
    if (canonicalJson(base) === canonicalJson(parsed)) return parsed;
    if (!(await ctx.forms.save(base, parsed)))
      throw new UseCaseError('conflict', 'form version changed');
    if (parsed.list !== base.list || parsed.kind !== base.kind)
      await ensureArchivePage(ctx, parsed);
    return parsed;
  },
});
