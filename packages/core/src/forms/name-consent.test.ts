// The consent to show a first name on the site (ADR 049) over the memory adapter: what a definition
// may hold, when a submission records it, and what ends it. The Postgres side is in
// `packages/db/src/campaigns/participation.test.ts`.

import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../invoke.js';
import { systemPrincipal } from '../principal.js';
import {
  FakeClock,
  FakePaymentProvider,
  MemoryUnitOfWork,
  TENANT,
  expectCode,
  principal,
} from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { signConfirmToken } from '../mailing/confirmation.js';
import { supporterIngestSubscriber } from '../supporters/service.js';
import { evaluateFields, validPredicateReferences } from './fields.js';
import { validFeed } from './feed/rules.js';
import type { FormFeed } from './feed/model.js';
import { FormDefinition, type FormField } from './model.js';

const NAME = { id: 'first', name: 'first_name', type: 'text', required: false } as const;
const BOX = { id: 'show', name: 'show_name', type: 'name-consent', required: false } as const;
const nameField: FormField = { ...NAME, label: { nl: 'Voornaam' } };
const box: FormField = { ...BOX, label: { nl: 'Toon mijn voornaam' }, nameFieldId: 'first' };

async function setup(kind: 'petition' | 'fundraiser') {
  const clock = new FakeClock();
  const uow = new MemoryUnitOfWork({ clock, paymentProvider: new FakePaymentProvider() });
  const invoker = new Invoker(buildRegistry(), uow);
  const admin = principal({
    capabilities: [
      'content:read',
      'content:write',
      'content:publish',
      'forms:read',
      'forms:write',
      'donations:read',
      'donations:write',
      'supporters:read',
      'supporters:write',
      'supporters:export',
      'mailing:read',
      'connections:read',
    ],
  });
  const campaign = await invoker.run(useCases.composeCampaign, admin, {
    kind,
    title: { nl: 'Het park' },
    defaultLocale: 'nl',
    locales: ['nl'],
    ...(kind === 'fundraiser' ? { goal: { target: 10_000, milestones: [] } } : {}),
  });
  const { item } = await invoker.run(useCases.getItem, admin, { itemId: campaign.landingItemId });
  await invoker.run(useCases.publishItem, admin, {
    itemId: item.id,
    revisionId: item.latestRevisionId,
    locale: 'nl',
  });
  await invoker.run(useCases.openCampaign, admin, {
    campaignId: campaign.id,
    baseUpdatedAt: campaign.updatedAt,
  });
  const read = () => invoker.run(useCases.getFormForAuthoring, admin, { id: campaign.formId! });
  const { form, version } = await read();
  await invoker.run(useCases.updateForm, admin, {
    baseVersion: version,
    value: { ...form, fields: [...form.fields, nameField, box] },
  });
  const stored = await read();
  const submit = async (values: Record<string, string | boolean>) => {
    const sent = await invoker.run(useCases.submitForm, admin, {
      formId: form.id,
      values: kind === 'fundraiser' ? { amount: '25', ...values } : values,
      locale: 'nl',
      ...(kind === 'fundraiser'
        ? { returnUrl: 'http://localhost:5173/probe/donation/{token}' }
        : {}),
    });
    if (sent.status !== 'accepted') throw new Error(JSON.stringify(sent));
    return sent.submissionId;
  };
  const consentOf = async (id: string) =>
    (await uow.run(systemPrincipal(TENANT, 'test'), (ctx) => ctx.submissions.findById(id)))!
      .nameConsent;
  return { uow, clock, invoker, admin, campaign, stored, submit, consentOf };
}

describe('a form that asks to show a first name', () => {
  const email: FormField = { name: 'email', type: 'email', required: true, label: { nl: 'E' } };
  const valid = (...fields: unknown[]) =>
    FormDefinition.safeParse({
      id: '00000000-0000-4000-8000-000000000001',
      kind: 'petition',
      list: 'news',
      fields: [email, ...fields],
      submitLabel: { nl: 'Teken' },
      thankYou: { nl: 'Dank' },
      consentTextVersion: 'v1',
    }).success;

  it('has one such box, never required, about an earlier text field', () => {
    expect(valid(nameField, box)).toBe(true);
    expect(valid(box, nameField)).toBe(false);
    expect(valid(box)).toBe(false);
    expect(valid({ ...nameField, type: 'phone' }, box)).toBe(false);
    expect(valid(nameField, box, { ...box, id: 'again', name: 'again' })).toBe(false);
    expect(valid(nameField, { ...box, required: true })).toBe(false);
    expect(valid(nameField, { ...box, requiredWhen: { op: 'present', fieldId: 'first' } })).toBe(
      false
    );
  });

  it('lets nothing else depend on the answer, and sends it to no provider', () => {
    const present = { op: 'present', fieldId: 'show' } as const;
    expect(validPredicateReferences(present, [nameField, box], true)).toBe(false);
    const form = { kind: 'petition', list: 'news', fields: [email, nameField, box] };
    const feed = (fieldId: string) =>
      ({ scope: 'news', mapping: [{ fieldId, target: 'X' }] }) as unknown as FormFeed;
    expect(validFeed(form as FormDefinition, feed('first'))).toBe(true);
    expect(validFeed(form as FormDefinition, feed('show'))).toBe(false);
  });

  it('is no consent for the list, and the other way round', () => {
    const consent = { name: 'news', type: 'consent', required: false, label: {} } as FormField;
    const ask = (values: Record<string, string>) =>
      evaluateFields([nameField, box, consent], { first_name: 'Miranda', ...values });
    expect(ask({ show_name: 'on' })).toMatchObject({
      consent: false,
      nameConsent: { field: 'show_name', nameField: 'first_name' },
    });
    expect(ask({ news: 'on' })).toMatchObject({ consent: true, nameConsent: null });
  });

  it('is refused on a form without a campaign', async () => {
    const { invoker, admin } = await setup('petition');
    const loose = await invoker.run(useCases.createForm, admin, { kind: 'petition' });
    const { version, campaignId } = await invoker.run(useCases.getFormForAuthoring, admin, {
      id: loose.id,
    });
    expect(campaignId).toBeNull();
    await expectCode(
      invoker.run(useCases.updateForm, admin, {
        baseVersion: version,
        value: { ...loose, fields: [...loose.fields, nameField, box] },
      }),
      'invalid_input',
      'forms.name-consent.campaign-only'
    );
  });
});

describe('the consent on a petition', () => {
  let t: Awaited<ReturnType<typeof setup>>;
  beforeEach(async () => {
    t = await setup('petition');
  });

  it('records nothing without the tick, or without a name', async () => {
    const without: Record<string, string | boolean>[] = [
      { first_name: 'Bram' },
      { first_name: 'Bram', show_name: false },
      { first_name: 'Bram', show_name: '' },
      { first_name: '  ', show_name: true },
      { show_name: true },
    ];
    for (const [i, values] of without.entries()) {
      const id = await t.submit({ email: `bram${i}@example.org`, ...values });
      expect(await t.consentOf(id)).toBeNull();
    }
  });

  it('keeps the tick with the fingerprint of the words, and shows it in the record', async () => {
    const id = await t.submit({
      email: 'miranda@example.org',
      first_name: 'Miranda',
      show_name: true,
    });
    expect(await t.consentOf(id)).toEqual({
      field: 'show_name',
      nameField: 'first_name',
      formVersion: t.stored.version,
    });
    const read = () =>
      t.invoker.run(useCases.getFormSubmission, t.admin, {
        formId: t.stored.form.id,
        submissionId: id,
      });
    expect((await read()).nameConsent).toBe(true);
    const withdraw = () =>
      t.invoker.run(useCases.withdrawNameConsent, t.admin, { submissionId: id });
    expect(await withdraw()).toEqual({ withdrawn: true });
    expect(await withdraw()).toEqual({ withdrawn: false });
    expect(await t.consentOf(id)).toBeNull();
    expect((await read()).nameConsent).toBe(false);
  });

  it('ends with the signature, and is in the export of a person', async () => {
    const ingest = supporterIngestSubscriber(t.uow);
    const signed = async (email: string) => {
      const submissionId = await t.submit({ email, first_name: 'Mia', show_name: true });
      const token = await signConfirmToken(
        t.uow.signer,
        { tenantId: TENANT, submissionId, list: t.stored.form.list },
        t.clock.now()
      );
      await t.invoker.run(useCases.confirmSubscription, t.admin, { token });
      const events = t.uow.store.outbox.splice(0).filter((e) => ingest.types.includes(e.type));
      for (const e of events) await ingest.handle(e);
      const supporter = await t.invoker.run(useCases.getSupporter, t.admin, { email });
      return { submissionId, supporterId: supporter.id };
    };
    const mia = await signed('mia@example.org');
    await t.invoker.run(useCases.withdrawParticipation, t.admin, {
      campaignId: t.campaign.id,
      supporterId: mia.supporterId,
    });
    expect(await t.consentOf(mia.submissionId)).toBeNull();

    const eva = await signed('eva@example.org');
    expect(await t.consentOf(eva.submissionId)).not.toBeNull();
    const record = await t.invoker.run(useCases.exportSupporterRecord, t.admin, {
      supporterId: eva.supporterId,
    });
    expect(JSON.stringify(record)).toContain(t.stored.version);
  });
});

it('a gift can carry the consent, and keeps standing when it is withdrawn', async () => {
  const t = await setup('fundraiser');
  const id = await t.submit({ email: 'noor@example.org', first_name: 'Noor', show_name: true });
  expect(await t.consentOf(id)).toMatchObject({ nameField: 'first_name' });
  await t.invoker.run(useCases.withdrawNameConsent, t.admin, { submissionId: id });
  expect(await t.consentOf(id)).toBeNull();
  expect(t.uow.store.for(TENANT).payments.size).toBe(1);
});
