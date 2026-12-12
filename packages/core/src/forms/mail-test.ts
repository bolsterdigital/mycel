// A test snapshots saved notification copy with sample values and queues one self-addressed mail.
// Rejected: using a fake submission or accepting a destination from the request.
import { z } from 'zod';
import { hashInput } from '../audit/model.js';
import { requireEntitled, reserveFormMailBudget } from '../entitlements/guards.js';
import { notFound, UseCaseError } from '../errors.js';
import { Locale } from '../i18n/locale.js';
import type { TransactionContext } from '../ports.js';
import { grants } from '../principal.js';
import { defineUseCase } from '../registry.js';
import { exampleId } from '../util/ids.js';
import { evaluateFields } from './fields.js';
import { FormMailActionId, ResolvedFormMail } from './mail-model.js';
import { resolveFormMail } from './mail-templates.js';
import { RawValues } from './model.js';

export const FORM_MAIL_TEST_REQUESTED = 'form.mail.test_requested';
export const FormMailTestProps = z.object({
  inboxKey: z.string().regex(/^[a-f0-9]{64}$/),
  locale: Locale,
  copy: ResolvedFormMail,
});

export async function testInbox(ctx: TransactionContext, operatorId: string) {
  const inbox = await ctx.members.verifiedInbox(operatorId);
  if (!inbox || !grants(inbox.capabilities, 'mailing:send')) return null;
  return {
    email: inbox.email,
    key: await hashInput(ctx.inputHasher, {
      domain: 'form-mail-test-inbox',
      tenantId: ctx.principal.tenantId,
      operatorId,
      email: inbox.email,
    }),
  };
}

export const sendFormMailTest = defineUseCase({
  name: 'form.mail.send_test',
  kind: 'command',
  requires: 'mailing:send',
  actors: ['operator'],
  effect: 'send',
  description:
    "Queue one saved form notification rendered with synthetic values as a test to the requesting operator's verified inbox. Reuse the same requestId when retrying the request within 24 hours.",
  input: z
    .object({
      formId: z.string().guid(),
      actionId: FormMailActionId,
      requestId: z.string().guid(),
      locale: Locale,
      values: RawValues,
    })
    .strict(),
  output: z.object({ status: z.enum(['queued', 'duplicate', 'unverified']) }),
  examples: [
    {
      input: {
        formId: exampleId(0xf000),
        actionId: 'notification',
        requestId: exampleId(1),
        locale: 'en',
        values: { email: 'sample@example.org' },
      },
    },
  ],
  async handler(ctx, { formId, actionId, requestId, locale, values }) {
    const { principal } = ctx;
    requireEntitled(principal, 'mailing.enabled');
    if (principal.actor.kind !== 'operator')
      throw new UseCaseError('forbidden', 'operator required');
    const { operatorId } = principal.actor;
    const inbox = await testInbox(ctx, operatorId);
    if (!inbox) return { status: 'unverified' as const };

    const form = await ctx.forms.findById(formId);
    if (!form) throw notFound('form');
    const { value } = await ctx.formMail.get();
    const settings = value.forms.find((entry) => entry.formId === form.id);
    const action = settings?.actions.find((a) => a.id === actionId && a.kind === 'notification');
    if (!action) throw notFound('form notification');
    const evaluated = evaluateFields(form.fields, values);
    if (evaluated.errors.length)
      throw new UseCaseError('invalid_input', 'forms.mail.preview.invalid');
    const copy = resolveFormMail(
      value,
      action.template,
      form,
      locale,
      evaluated.values,
      action.kind
    );

    const now = ctx.clock.now();
    const requestKey = `forms.mail.test:request:${operatorId}:${requestId.toLowerCase()}`;
    if (!(await ctx.rateLimits.cooldown(requestKey, 24 * 3600)))
      return { status: 'duplicate' as const };
    const hourly = { windowSeconds: 3600 };
    if (
      !(await ctx.rateLimits.hit(`forms.mail.test:operator:${operatorId}`, {
        ...hourly,
        max: 3,
      })) ||
      !(await ctx.rateLimits.hit('forms.mail.test:tenant', { ...hourly, max: 20 }))
    )
      throw new UseCaseError('limit_exceeded', 'form test mail hourly limit', [
        { path: '', message: 'forms.mail.test.rate-limited' },
      ]);
    await reserveFormMailBudget(ctx, now.toISOString().slice(0, 7), 1);
    await ctx.events.publish({
      id: ctx.ids.next(),
      tenantId: principal.tenantId,
      type: FORM_MAIL_TEST_REQUESTED,
      occurredAt: now,
      actor: principal.actor,
      props: { inboxKey: inbox.key, locale, copy },
    });
    return { status: 'queued' as const };
  },
});
