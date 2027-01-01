// Project the pinned submission, since today's form may have renamed or removed fields.
// Only explicit visitor-facing values cross the registry boundary, never the mail pins or IP hash.
import { z } from 'zod';
import { defineUseCase } from '../../registry.js';
import { notFound } from '../../errors.js';
import { exampleId, Uuid } from '../../util/ids.js';
import { MAX_PAGE_SIZE } from '../../util/page-size.js';
import { iso } from '../../util/date.js';
import { csvFile } from '../../util/csv.js';
import { Locale } from '../../i18n/locale.js';
import { answerText } from './answers.js';
import { FieldValue, fieldId as stableFieldId } from '../fields.js';
import type { Submission } from '../model.js';
import type { TransactionContext } from '../../ports.js';

const filter = {
  formId: Uuid,
  q: z.string().trim().min(1).max(320).optional(),
  status: z.enum(['confirmed', 'unconfirmed']).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  until: z.string().datetime({ offset: true }).optional(),
};
const position = z.object({ createdAt: z.string().datetime(), id: Uuid });
const field = z.object({
  fieldId: z.string(),
  label: z.record(z.string(), z.string()),
  type: z.string(),
  value: FieldValue.nullable(),
  /** The value as a person reads it: the label of a choice, yes or no for a tick. */
  text: z.string(),
  state: z.enum(['active', 'discarded']),
});

/** One language for the answers of a whole list or file; without it each keeps its own. */
const answersIn = Locale.optional();

function fieldsOf(s: Submission, locale = s.locale): z.infer<typeof field>[] {
  const pin = s.evaluation;
  if (!pin)
    return Object.entries(s.values).map(([fieldId, value]) => ({
      fieldId,
      label: {},
      type: fieldId === 'email' ? 'email' : 'unknown',
      value,
      text: answerText(undefined, value, locale, '; '),
      state: 'active',
    }));
  return pin.definition.fields.flatMap((f) => {
    const fieldId = stableFieldId(f),
      discarded = pin.discardedFieldIds.includes(fieldId);
    if (!discarded && !pin.activeFieldIds.includes(fieldId)) return [];
    return [
      {
        fieldId,
        label: f.label,
        type: f.type,
        value: discarded ? null : (s.values[f.name] ?? null),
        text: discarded ? '' : answerText(f, s.values[f.name], locale, '; '),
        state: discarded ? 'discarded' : 'active',
      },
    ];
  });
}
const pos = (s: Submission) => ({ createdAt: iso(s.createdAt), id: s.id });
async function formFor(ctx: TransactionContext, id: string) {
  const form = await ctx.forms.findById(id);
  if (!form) throw notFound('form');
  return form;
}
export const listFormSubmissions = defineUseCase({
  name: 'form.submission.list',
  kind: 'query',
  requires: 'supporters:read',
  description:
    'Read one page of form submissions, newest first. Filter by literal address prefix, confirmation and an inclusive start or exclusive end. Pass next as after. Answers read as the visitor saw them, in locale when given.',
  input: z
    .object({
      ...filter,
      locale: answersIn,
      after: position.optional(),
      limit: z.number().int().min(1).max(MAX_PAGE_SIZE).optional(),
    })
    .strict(),
  output: z.object({
    submissionMonths: z.number(),
    total: z.number(),
    next: position.nullable(),
    submissions: z.array(
      z.object({
        id: Uuid,
        createdAt: z.string(),
        confirmed: z.boolean(),
        email: z.string(),
        version: z.string().nullable(),
        summary: z.array(
          z.object({ fieldId: z.string(), label: field.shape.label, value: z.string() })
        ),
      })
    ),
  }),
  examples: [{ input: { formId: exampleId(0xf000) } }],
  async handler(ctx, { limit = 50, after, locale, ...filter }) {
    await formFor(ctx, filter.formId);
    const { rows, total } = await ctx.submissions.page(filter, { after, limit: limit + 1 });
    const page = rows.slice(0, limit);
    return {
      submissionMonths: (await ctx.siteSettings.retention()).value.submissionMonths,
      total,
      next: rows.length > limit ? pos(page.at(-1)!) : null,
      submissions: page.map((s) => {
        const fields = fieldsOf(s, locale);
        return {
          ...pos(s),
          confirmed: !!(s.confirmedAt || s.participationConfirmedAt),
          version: s.evaluation?.version ?? null,
          email: fields.find((f) => f.type === 'email' && f.state === 'active')?.text ?? '',
          summary: fields
            .filter((f) => f.type !== 'email' && f.type !== 'hidden' && f.text !== '')
            .slice(0, 2)
            .map((f) => ({
              fieldId: f.fieldId,
              label: f.label,
              value: Array.from(f.text).slice(0, 80).join(''),
            })),
        };
      }),
    };
  },
});
export const getFormSubmission = defineUseCase({
  name: 'form.submission.get',
  kind: 'query',
  requires: 'supporters:read',
  description:
    'Read the values and confirmation evidence of one submission of this form, using its pinned labels.',
  input: z.object({ formId: Uuid, submissionId: Uuid }).strict(),
  output: z.object({
    id: Uuid,
    createdAt: z.string(),
    locale: z.string(),
    pageUrl: z.string().nullable(),
    list: z.string(),
    consentTextVersion: z.string(),
    version: z.string().nullable(),
    confirmedAt: z.string().nullable(),
    participationConfirmedAt: z.string().nullable(),
    /**
     * Whether the site may show their first name beside what they did (ADR 049); null when the
     * form did not ask. False too after a withdrawal, whatever the answer among `fields` says.
     */
    nameConsent: z.boolean().nullable(),
    fields: z.array(field),
  }),
  examples: [{ input: { formId: exampleId(0xf000), submissionId: exampleId(1) } }],
  async handler(ctx, { formId, submissionId }) {
    const s = await ctx.submissions.findById(submissionId);
    if (!s || s.formId !== formId) throw notFound('submission');
    return {
      ...pos(s),
      locale: s.locale,
      pageUrl: s.pageUrl,
      list: s.list,
      consentTextVersion: s.consentTextVersion,
      version: s.evaluation?.version ?? null,
      confirmedAt: iso(s.confirmedAt),
      participationConfirmedAt: iso(s.participationConfirmedAt),
      nameConsent: s.evaluation?.definition.fields.some((f) => f.type === 'name-consent')
        ? !!s.nameConsent
        : null,
      fields: fieldsOf(s),
    };
  },
});
export const withdrawNameConsent = defineUseCase({
  name: 'form.name_consent.withdraw',
  kind: 'command',
  requires: 'supporters:write',
  description:
    "Withdraw someone's consent to show their first name on the site, at their request. Their signature, signup or gift stays and counts; withdrawing a participation (campaign.participation.withdraw) ends this consent too.",
  input: z.object({ submissionId: Uuid }).strict(),
  output: z.object({ withdrawn: z.boolean() }),
  examples: [{ input: { submissionId: exampleId(1) } }],
  async handler(ctx, { submissionId }) {
    if (!(await ctx.submissions.findById(submissionId))) throw notFound('submission');
    return { withdrawn: await ctx.submissions.withdrawNameConsent(submissionId) };
  },
});
export const exportFormSubmissions = defineUseCase({
  name: 'form.submission.export',
  kind: 'command',
  effect: 'export',
  requires: 'supporters:export',
  description:
    'Export up to 50,000 matching submissions as CSV, with current and historical field IDs. Choices read as their labels, in locale when given.',
  input: z.object({ ...filter, locale: answersIn }).strict(),
  output: z.object({
    csv: z.string(),
    rows: z.number(),
    total: z.number(),
    truncated: z.boolean(),
  }),
  examples: [{ input: { formId: exampleId(0xf000) } }],
  async handler(ctx, { locale, ...filter }) {
    const form = await formFor(ctx, filter.formId);
    const columns = new Set(form.fields.map(stableFieldId));
    const records: { metadata: string[]; values: Map<string, string> }[] = [];
    let total = 0,
      after: z.infer<typeof position> | undefined;
    while (records.length < 50_000) {
      const limit = Math.min(1000, 50_000 - records.length);
      const page = await ctx.submissions.page(filter, { after, limit });
      total = page.total;
      for (const s of page.rows) {
        const values = new Map<string, string>();
        for (const f of s.evaluation?.definition.fields ?? []) columns.add(stableFieldId(f));
        for (const f of fieldsOf(s, locale)) {
          columns.add(f.fieldId);
          values.set(f.fieldId, f.text);
        }
        records.push({
          metadata: [iso(s.createdAt), iso(s.confirmedAt) ?? '', s.locale, s.pageUrl ?? '', s.id],
          values,
        });
      }
      if (page.rows.length < limit || records.length >= total) break;
      after = pos(page.rows.at(-1)!);
    }
    const header = [
      'submitted_at',
      'confirmed_at',
      'locale',
      'page_url',
      'submission_id',
      ...columns,
    ];
    return {
      csv: csvFile(
        header,
        records.map((r) => [...r.metadata, ...Array.from(columns, (c) => r.values.get(c) ?? '')])
      ),
      rows: records.length,
      total,
      truncated: total > records.length,
    };
  },
});
