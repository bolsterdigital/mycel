// Form mail conformance: immutable routing/copy, recipient admission and conservative recovery.
// Existing mail send-attempt tests own provider ambiguity; these prove the form integration.
import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../invoke.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { anonymousPrincipal, systemPrincipal } from '../principal.js';
import { DEFAULT_ACCESS } from '../entitlements/model.js';
import {
  FakeClock,
  MemoryMailer,
  MemoryIdentityStore,
  MemoryTenants,
  MemoryUnitOfWork,
  conditionalProbeForm,
  probeFormMail,
  probeTenant,
  TENANT,
} from '../testing/index.js';
import { formMailSource, formMailSubscriber } from './mail-delivery.js';
import { exampleId } from '../util/ids.js';
import { FORM_MAIL_TEST_REQUESTED } from './mail-test.js';
import { FORM_MAIL_SUBSCRIBER } from './mail-planning.js';
import { confirmationMailSource } from '../mailing/confirmation.js';
import { supporterIngestSubscriber } from '../supporters/service.js';
import { rebuildProjection } from '../supporters/model.js';
import { reconcileMail } from '../mailing/send-attempts.js';
import type { FieldValue } from './fields.js';
import type { FormMailSettings } from './mail-model.js';
import { PARTICIPATION_REQUESTED } from './events.js';
import { principal } from '../testing/index.js';
const FORM = '01900000-0000-7000-8000-00000000f000';
const OTHER = '01900000-0000-7000-8000-00000000bbbb';
const admin = systemPrincipal(TENANT, 'form-mail-test');

describe('form mail actions', () => {
  let uow: MemoryUnitOfWork, invoker: Invoker, clock: FakeClock, mailer: MemoryMailer;
  const deps = () => ({
    uow,
    clock,
    mailer,
    tenants: new MemoryTenants([probeTenant(TENANT)]),
    from: { email: 'verified@example.org', name: 'Installation' },
    platform: { platformOrigin: 'https://admin.example.org' },
    access: async () => DEFAULT_ACCESS,
    reconcileLagMs: 0,
  });
  const events = () => uow.store.outbox.filter((e) => e.type === 'form.mail.planned');
  const configure = async (value = probeFormMail(FORM), principal = admin) => {
    const state = await uow.run(admin, (ctx) => ctx.formMail.get());
    return invoker.run(useCases.updateFormMailSettings, principal, {
      baseVersion: state.version,
      value,
    });
  };
  async function submit(
    email = 'visitor@example.org',
    values: Record<string, string | boolean> = {}
  ) {
    const result = await invoker.run(useCases.submitForm, admin, {
      formId: FORM,
      locale: 'en',
      values: { email, contact_only: true, topic: 'question', message: '<b>Hello</b>', ...values },
    });
    if (result.status !== 'accepted') throw new Error(JSON.stringify(result));
    return result.submissionId;
  }
  beforeEach(async () => {
    clock = new FakeClock();
    uow = new MemoryUnitOfWork({ clock });
    invoker = new Invoker(buildRegistry(), uow);
    mailer = new MemoryMailer();
    await uow.run(admin, (ctx) => ctx.forms.insert(conditionalProbeForm(FORM)));
    await configure();
  });
  const testInput = {
    formId: FORM,
    actionId: 'question',
    locale: 'en',
    values: {
      email: 'sample@example.org',
      contact_only: true,
      topic: 'question',
      message: '<b>Hello</b>',
    },
    requestId: exampleId(0xa01),
  };
  const testEvents = () => uow.store.outbox.filter((e) => e.type === FORM_MAIL_TEST_REQUESTED);
  async function operator(name = 'operator', verify = true) {
    const identity = new MemoryIdentityStore(
      uow.store,
      new MemoryTenants([probeTenant(TENANT)]),
      clock
    );
    const claims = {
      issuer: 'https://idp.example.org',
      subject: name,
      email: `${name}@example.org`,
      emailVerified: true,
    };
    const member = await invoker.run(useCases.inviteMember, admin, {
      email: claims.email,
      capabilities: ['mailing:send'],
    });
    if (verify) await identity.login(claims);
    return {
      identity,
      claims,
      actor: principal({
        actor: { kind: 'operator', operatorId: member.operatorId },
        capabilities: ['mailing:send'],
      }),
      id: member.operatorId,
    };
  }
  it('queues one saved test notification for the verified operator and delivers it at most once', async () => {
    const { actor } = await operator();
    const settings = probeFormMail(FORM);
    settings.forms[0]!.enabled = false;
    await configure(settings);
    const send = () => invoker.run(useCases.sendFormMailTest, actor, testInput);
    expect((await Promise.all([send(), send()])).map((r) => r.status).sort()).toEqual([
      'duplicate',
      'queued',
    ]);
    expect(testEvents()).toHaveLength(1);
    const event = testEvents()[0]!;
    expect(JSON.stringify(event.props)).not.toContain('@');
    expect(events()).toHaveLength(0);
    settings.templates[0]!.text.en = 'Edited after the test was queued';
    await configure(settings);
    const sender = formMailSubscriber(deps());
    await sender.handle(event);
    await sender.handle(event);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]).toMatchObject({
      from: { email: 'verified@example.org', name: 'Probe' },
      to: { email: 'operator@example.org' },
      subject: '[Test] Team Ask a question',
      text: 'Message: <b>Hello</b>',
      stream: 'transactional',
    });
    expect(mailer.sent[0]?.html).toContain('&lt;b&gt;Hello&lt;/b&gt;');
  });
  it('requires an operator with mail permission and rechecks the verified address and grants at dispatch', async () => {
    const { actor, identity, claims, id } = await operator('operator', false);
    await expect(invoker.run(useCases.sendFormMailTest, admin, testInput)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(
      invoker.run(
        useCases.sendFormMailTest,
        { ...actor, capabilities: ['mailing:read'] },
        testInput
      )
    ).rejects.toMatchObject({ code: 'forbidden' });
    expect(await invoker.run(useCases.sendFormMailTest, actor, testInput)).toEqual({
      status: 'unverified',
    });
    expect(testEvents()).toHaveLength(0);
    await identity.login(claims);
    await expect(
      invoker.call(actor, 'form.mail_test.send', { ...testInput, recipient: 'other@example.org' })
    ).rejects.toMatchObject({ code: 'invalid_input' });
    await invoker.run(useCases.sendFormMailTest, actor, testInput);
    const event = testEvents()[0]!;
    const source = formMailSource(deps());
    expect((await source(event))?.to.email).toBe(claims.email);
    await identity.login({ ...claims, email: 'changed@example.org' });
    expect(await source(event)).toBeNull();
    await identity.login(claims);
    await uow.run(admin, (ctx) => ctx.members.update(id, ['mailing:read']));
    expect(await source(event)).toBeNull();
  });
  it('caps test requests per operator and per tenant', async () => {
    const { actor } = await operator();
    const send = (who = actor, requestId = exampleId(0xa04)) =>
      invoker.run(useCases.sendFormMailTest, who, { ...testInput, requestId });
    for (const n of [0xa01, 0xa02, 0xa03]) await send(actor, exampleId(n));
    await expect(send()).rejects.toMatchObject({
      issues: [{ message: 'forms.mail.test.rate-limited' }],
    });
    for (let n = 0; n < 6; n++) {
      const member = await operator(`tester-${n}`);
      await send(member.actor, exampleId(0xa01));
      await send(member.actor, exampleId(0xa02));
      const last = send(member.actor, exampleId(0xa03));
      if (n === 5)
        await expect(last).rejects.toMatchObject({
          issues: [{ message: 'forms.mail.test.rate-limited' }],
        });
      else await last;
    }
    expect(testEvents()).toHaveLength(20);
    clock.advance(3_600_000);
    expect(await send(actor, exampleId(0xa05))).toEqual({ status: 'queued' });
  });
  it('routes two independent conditions and pins copy before edits; repeated delivery sends once', async () => {
    const id = await submit();
    const original = events()[0]!;
    const settings = probeFormMail(FORM);
    settings.templates[0]!.text.en = 'Edited later';
    await configure(settings);
    const source = formMailSource(deps());
    const link = `https://admin.example.org/admin/probe/forms/${FORM}/submissions/${id}`;
    expect((await source(original))?.text).toBe(
      `Message: <b>Hello</b>\n\nView the submission: ${link}`
    );
    expect((await source(original))?.html).toContain(`<a href="${link}">View the submission</a>`);
    expect((await source(original))?.html).toContain('&lt;b&gt;Hello&lt;/b&gt;');
    const sender = formMailSubscriber(deps());
    await sender.handle(original);
    await sender.handle(original);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]?.from).toEqual({ email: 'verified@example.org', name: 'Probe' });
    expect(mailer.sent[0]?.to.email).toBe('questions@example.org');
    expect(
      await invoker.run(useCases.getFormMailStatus, admin, { submissionId: id })
    ).toMatchObject({ actions: [{ actionId: 'question', state: 'sent', attempts: 1 }] });
    await submit('second@example.org', { topic: 'other', message: 'forged inactive' });
    const other = events()[1]!;
    expect((await source(other))?.to.email).toBe('other@example.org');
    expect((await source(other))?.text).toMatch(/^Local other message\n\nView the submission: /);
    expect(events()).toHaveLength(2);
    // A copied event with a fresh id cannot create a second intent for the pinned action.
    expect(await source({ ...original, id: OTHER })).toBeNull();
  });
  // A visitor decides a URL field's value, so a notification carries it as text (MY-319 PR 2).
  it('puts a web address in a notification as plain text, never as a link', async () => {
    const settings = probeFormMail(FORM);
    settings.templates[0]!.text.en = 'Source: {{field:source_url}}';
    await configure(settings);
    const typed = 'https://example.org/bron?a=1&b="<x>"';
    await submit('url@example.org', { source_url: typed });
    const mail = await formMailSource(deps())(events()[0]!);
    expect(mail?.text).toMatch(/^Source: .*\n\nView the submission: /);
    expect(mail?.text).toContain(`Source: ${typed}\n`);
    expect(mail?.html).toContain('https://example.org/bron?a=1&amp;b=&quot;&lt;x&gt;&quot;');
    // The one link is ours, to the submission.
    expect(mail?.html.match(/<a\b/gi)).toHaveLength(1);
    expect(mail?.html).toContain('<a href="https://admin.example.org/');
  });
  it('previews the same predicates and explicitly names tenant/local/platform inheritance', async () => {
    const preview = await invoker.run(useCases.previewFormMail, admin, {
      formId: FORM,
      locale: 'en',
      values: { email: 'v@example.org', topic: 'other', contact_only: true },
    });
    expect(preview.actions).toMatchObject([
      {
        actionId: 'question',
        matches: false,
        copy: { sources: { subject: 'tenant', text: 'tenant' } },
      },
      { actionId: 'other', matches: true, copy: { sources: { subject: 'tenant', text: 'local' } } },
    ]);
    expect(events()).toHaveLength(0);
    const settings = probeFormMail(FORM);
    settings.forms[0]!.actions[0]!.template = {};
    await configure(settings);
    const platform = await invoker.run(useCases.previewFormMail, admin, {
      formId: FORM,
      locale: 'nl',
      values: { email: 'v@example.org', topic: 'question', message: 'Vraag', contact_only: true },
    });
    expect(platform.actions[0]?.copy).toMatchObject({
      subject: 'Nieuwe formulierinzending',
      sources: { subject: 'platform', text: 'platform' },
    });
  });
  it('previews a notification that is not saved, beside the saved ones, and stores nothing', async () => {
    const saved = await invoker.run(useCases.getFormMailSettings, admin, {});
    const preview = (when?: object, text = 'Van {{field:email}}') =>
      invoker.run(useCases.previewFormMail, admin, {
        formId: FORM,
        locale: 'nl',
        values: { email: 'v@example.org', topic: 'other', contact_only: true },
        draft: {
          ...(when ? { when } : {}),
          template: { override: { text: { nl: text } } },
        },
      } as never);
    expect((await preview()).draft).toEqual({
      matches: true,
      copy: {
        subject: 'Nieuwe formulierinzending',
        text: 'Van v@example.org',
        sources: { subject: 'platform', text: 'local' },
      },
    });
    const question = { op: 'equals', fieldId: 'topic', value: 'question' };
    expect((await preview(question)).draft?.matches).toBe(false);
    expect((await preview()).actions).toHaveLength(2);
    await expect(preview({ ...question, fieldId: 'gone' })).rejects.toMatchObject({
      code: 'invalid_input',
    });
    await expect(preview(undefined, '{{field:gone}}')).rejects.toMatchObject({
      code: 'invalid_input',
    });
    expect(await invoker.run(useCases.getFormMailSettings, admin, {})).toEqual(saved);
    expect(events()).toHaveLength(0);
  });
  it('keeps recipients private and refuses visitor routing, headers and broken typed references', async () => {
    const publicForm = await invoker.run(
      useCases.getForm,
      anonymousPrincipal(TENANT, ['forms:read']),
      { id: FORM }
    );
    expect(JSON.stringify(publicForm)).not.toContain('questions@example.org');
    await submit('visitor@example.org', { to: 'victim@example.org' });
    expect((await formMailSource(deps())(events()[0]!))?.to.email).toBe('questions@example.org');
    for (const mutate of [
      (s: FormMailSettings) => {
        s.forms[0]!.actions[0]!.recipients = ['{{field:email}}'];
      },
      (s: FormMailSettings) => {
        s.templates[0]!.subject.en = 'Subject\r\nBcc: victim@example.org';
      },
      (s: FormMailSettings) => {
        s.forms[0]!.actions[0]!.when = { op: 'equals', fieldId: 'topic', value: true };
      },
      (s: FormMailSettings) => {
        s.templates[0]!.text.en = '{{field:missing}}';
      },
    ]) {
      const settings = probeFormMail(FORM);
      mutate(settings);
      await expect(configure(settings)).rejects.toMatchObject({ code: 'invalid_input' });
    }
  });
  it('separates authoring, publishing and mail capabilities and rejects a stale settings write', async () => {
    const writer = { ...admin, capabilities: ['forms:write'] as const };
    await expect(
      configure(probeFormMail(FORM), { ...writer, capabilities: [...writer.capabilities] })
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      configure(probeFormMail(FORM), { ...admin, capabilities: ['forms:write', 'mailing:send'] })
    ).rejects.toMatchObject({ code: 'forbidden' });
    await expect(
      invoker.run(useCases.updateFormMailSettings, admin, {
        baseVersion: 0,
        value: probeFormMail(FORM),
      })
    ).rejects.toMatchObject({ code: 'conflict' });
  });
  it('checks active approval, tenant status and erased submissions at dispatch and replay', async () => {
    const id = await submit();
    const event = events()[0]!;
    const settings = probeFormMail(FORM);
    settings.forms[0]!.actions[0]!.recipients = ['replacement@example.org'];
    await configure(settings);
    expect(await formMailSource(deps())(event)).toBeNull();
    await configure();
    expect(
      await formMailSource({
        ...deps(),
        access: async () => ({ ...DEFAULT_ACCESS, status: 'suspended' }),
      })(event)
    ).toBeNull();
    const otherAdmin = systemPrincipal(OTHER, 'test');
    expect(await invoker.run(useCases.getFormMailSettings, otherAdmin, {})).toMatchObject({
      version: 0,
    });
    await expect(
      invoker.run(useCases.replayFormMail, otherAdmin, { submissionId: id, eventId: event.id })
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(await formMailSource(deps())({ ...event, tenantId: OTHER })).toBeNull();
    uow.store.for(TENANT).submissions.delete(id);
    expect(await formMailSource(deps())(event)).toBeNull();
  });
  it('keeps unknown delivery visible and reconciles before a controlled retry with frozen copy', async () => {
    const id = await submit();
    const event = events()[0]!;
    let sends = 0,
      accepted = false;
    const uncertain = {
      async send() {
        sends++;
        throw new Error('timeout visitor@example.org');
      },
      async lookup() {
        return accepted ? { providerIds: ['accepted-1'] } : null;
      },
    };
    const delivery = { ...deps(), mailer: uncertain };
    await formMailSubscriber(delivery).handle(event);
    expect(
      await invoker.run(useCases.getFormMailStatus, admin, { submissionId: id })
    ).toMatchObject({
      actions: [
        { state: 'unknown', lastError: expect.not.stringContaining('visitor@example.org') },
      ],
    });
    await invoker.run(useCases.replayFormMail, admin, { submissionId: id, eventId: event.id });
    const message = (await formMailSource(delivery)(event))!;
    await reconcileMail(delivery, event, FORM_MAIL_SUBSCRIBER, message);
    expect(sends).toBe(1);
    accepted = true;
    await reconcileMail(delivery, event, FORM_MAIL_SUBSCRIBER, message);
    expect(sends).toBe(1);
    expect(
      await invoker.run(useCases.getFormMailStatus, admin, { submissionId: id })
    ).toMatchObject({ actions: [{ state: 'sent' }] });
    expect(
      await invoker.run(useCases.replayFormMail, admin, { submissionId: id, eventId: event.id })
    ).toEqual({ scheduled: false });
  });
  it('tells a delivery record past its retention term from mail that has not started', async () => {
    const id = await submit();
    const event = events()[0]!;
    const state = async () =>
      (await invoker.run(useCases.getFormMailStatus, admin, { submissionId: id })).actions[0]!
        .state;
    expect(await state()).toBe('pending');
    await formMailSubscriber(deps()).handle(event);
    expect(await state()).toBe('sent');
    // What `retention.apply` does after 30 days: the event and its intent go, the submission
    // stays for its own, longer term.
    uow.store.keptEvents.delete(event.id);
    uow.store.for(TENANT).mailSends.clear();
    expect(await state()).toBe('expired');
    const jobs = uow.store.jobs.length;
    expect(
      await invoker.run(useCases.replayFormMail, admin, { submissionId: id, eventId: event.id })
    ).toEqual({ scheduled: false });
    expect(uow.store.jobs).toHaveLength(jobs);
  });
  it('pins confirmation copy and retains the mandatory confirmation URL after template and form edits', async () => {
    await submit('signup@example.org', { contact_only: false, consent: true });
    const event = uow.store.outbox.find((e) => e.type === 'newsletter.subscribed')!;
    const settings = probeFormMail(FORM);
    settings.forms[0]!.confirmation!.override!.subject!.en = 'Edited';
    await configure(settings);
    const current = (await uow.run(admin, (ctx) => ctx.forms.findById(FORM)))!;
    await uow.run(admin, (ctx) =>
      ctx.forms.insert({
        ...current,
        fields: current.fields.map((f) =>
          f.name === 'message' ? { ...f, name: 'renamed_message' } : f
        ),
      })
    );
    const source = confirmationMailSource({
      ...deps(),
      signer: uow.signer,
      tenants: new MemoryTenants([probeTenant(TENANT)]),
      platform: { platformOrigin: 'https://example.org', siteUrlMode: 'path' },
    });
    const message = await source(event);
    expect(message?.subject).toBe('Pinned confirmation');
    expect(message?.text).toContain('Please confirm.');
    expect(message?.text).toContain('/confirm?token=');
    const subId = event.props['submissionId'] as string;
    uow.store.for(TENANT).submissions.delete(subId);
    expect(await source(event)).toBeNull();
  });
  it('allows one designated receipt without marketing consent and preserves the five-post cap', async () => {
    const settings = probeFormMail(FORM);
    settings.forms[0]!.actions = [
      { id: 'receipt', kind: 'receipt', enabled: true, recipients: [], template: {} },
    ];
    await configure(settings);
    await submit();
    for (let n = 0; n < 4; n++)
      expect(
        await invoker.run(useCases.submitForm, admin, {
          formId: FORM,
          locale: 'en',
          values: { email: 'visitor@example.org', contact_only: true },
        })
      ).toMatchObject({ status: 'rejected', reason: 'recipient-limited' });
    expect(events()).toHaveLength(1);
    await formMailSubscriber(deps()).handle(events()[0]!);
    expect(mailer.sent).toHaveLength(1);
    expect(mailer.sent[0]?.to.email).toBe('visitor@example.org');
    expect(uow.store.outbox.filter((e) => e.type === 'newsletter.subscribed')).toHaveLength(0);
    await submit('signup@example.org', { contact_only: false, consent: true });
    expect(events()).toHaveLength(1); // The mandatory opt-in message is the designated visitor response.
  });
  // Someone registers in the morning and authorises another member in the afternoon: both count.
  // The address was typed by a visitor, so mail to it stays at one a day.
  it.each(['rsvp', 'contact', 'other'] as const)(
    'keeps and reports a second submission of a %s form on one day, with one receipt',
    async (kind) => {
      await uow.run(admin, (ctx) => ctx.forms.insert({ ...conditionalProbeForm(FORM), kind }));
      const settings = probeFormMail(FORM);
      settings.forms[0]!.actions = [
        {
          id: 'notify',
          kind: 'notification',
          enabled: true,
          recipients: ['office@example.org'],
          template: {},
        },
        { id: 'receipt', kind: 'receipt', enabled: true, recipients: [], template: {} },
      ];
      await configure(settings);
      const sentTo = () => events().map((e) => e.props['recipient']);

      await submit('visitor@example.org', { message: 'I come online' });
      await submit('visitor@example.org', { message: 'I authorise Bo' });
      const kept = [...uow.store.for(TENANT).submissions.values()];
      expect(kept.map((s) => s.values['message'])).toEqual(['I come online', 'I authorise Bo']);
      expect(sentTo()).toEqual(['office@example.org', 'visitor@example.org', 'office@example.org']);

      // A day later the address may have a receipt again.
      clock.advance(24 * 60 * 60 * 1000 + 1000);
      await submit();
      expect(sentTo().slice(3)).toEqual(['office@example.org', 'visitor@example.org']);
    }
  );
  const office = (template: FormMailSettings['forms'][0]['actions'][0]['template'] = {}) => {
    const settings = probeFormMail(FORM);
    settings.forms[0]!.actions = [
      {
        id: 'notify',
        kind: 'notification',
        enabled: true,
        recipients: ['office@example.org'],
        template,
      },
    ];
    return settings;
  };
  const answer = (values: Record<string, FieldValue>, email = 'visitor@example.org') =>
    invoker.run(useCases.submitForm, admin, {
      formId: FORM,
      locale: 'nl',
      values: { email, contact_only: true, topic: 'question', message: 'Een\ntwee', ...values },
    });
  const textOf = (n = 0) => (events()[n]!.props['copy'] as { text: string }).text;
  it('tells the organisation every answer in the words the visitor saw', async () => {
    await configure(office());
    await answer({ interests: ['local', 'events'], count: 3 });
    const text = textOf();
    expect(text).toMatch(/^Er is een nieuwe formulierinzending ontvangen\.\n\n/);
    expect(text).toContain('Interesses: Lokaal nieuws, Bijeenkomsten');
    expect(text).toContain('Je vraag:\nEen\ntwee');
    expect(text).toContain('Aantal personen: 3');
    expect(text).toContain(': Ja');
    // Never the stored key, an empty optional answer or a field the visitor did not see.
    expect(text).not.toMatch(/local,|true|Telefoonnummer|public-corpus/);
  });
  it('leaves the answers out of own copy unless the editor inserts them, and never mails them to a visitor', async () => {
    await configure(office({ override: { text: { nl: 'Nieuw: {{field:interests}}' } } }));
    await answer({ interests: ['events'] });
    expect(textOf()).toBe('Nieuw: Bijeenkomsten');
    await configure(office({ override: { text: { nl: 'Zie:\n{{answers}}' } } }));
    await answer({}, 'second@example.org');
    expect(textOf(1)).toContain('E-mailadres: second@example.org');

    const receipt = office({ override: { text: { nl: '{{answers}}' } } });
    receipt.forms[0]!.actions[0] = {
      ...receipt.forms[0]!.actions[0]!,
      kind: 'receipt',
      recipients: [],
    };
    const confirmation = office();
    confirmation.forms[0]!.confirmation = { override: { text: { nl: '{{answers}}' } } };
    for (const refused of [
      receipt,
      confirmation,
      office({ override: { subject: { nl: '{{answers}}' } } }),
    ])
      await expect(configure(refused)).rejects.toMatchObject({ code: 'invalid_input' });
  });
  it('keeps a submission whose answers are longer than a mail may be', async () => {
    await configure(office({ override: { text: { nl: '{{answers}}'.repeat(1000) } } }));
    expect(await answer({})).toMatchObject({ status: 'accepted' });
    expect(textOf()).toHaveLength(20000);
  });
  // Twenty mails an hour to one address is a limit on mail, not on registrations.
  it('keeps the twenty-first submission of an hour and leaves out only its mail', async () => {
    await configure(office());
    for (let n = 0; n < 21; n++)
      expect(await answer({}, `v${n}@example.org`)).toMatchObject({ status: 'accepted' });
    expect(uow.store.for(TENANT).submissions.size).toBe(21);
    expect(events()).toHaveLength(20);
    clock.advance(3_600_000);
    await answer({}, 'later@example.org');
    expect(events()).toHaveLength(21);
  });
  it('ignores inactive inherited-key predicates and gives equal action versions to different submissions', async () => {
    const form = conditionalProbeForm(FORM);
    form.fields.splice(2, 0, {
      id: 'constructor',
      name: 'selection',
      type: 'checkbox',
      required: false,
      label: { en: 'Selection' },
      activeWhen: { op: 'equals', fieldId: 'contact_only', value: false },
    });
    await uow.run(admin, (ctx) => ctx.forms.insert(form));
    const settings = probeFormMail(FORM);
    settings.forms[0]!.actions[0]!.when = {
      op: 'not-equals',
      fieldId: 'constructor',
      value: false,
    };
    await configure(settings);
    await submit('inactive@example.org', { selection: true });
    expect(events()).toHaveLength(0);
    await configure();
    await submit('first-version@example.org');
    await submit('second-version@example.org');
    expect(events()[0]?.props['actionVersion']).toBe(events()[1]?.props['actionVersion']);
    expect(events()[0]?.id).not.toBe(events()[1]?.id);
  });
  it('checks withdrawal again before confirmation dispatch and keeps abandoned actions unreplayable', async () => {
    await submit('withdrawn@example.org', { contact_only: false, consent: true });
    const event = uow.store.outbox.find((e) => e.type === 'newsletter.subscribed')!;
    await supporterIngestSubscriber(uow).handle(event);
    await uow.run(admin, async (ctx) => {
      const projection = (await ctx.supporters.getProjection('withdrawn@example.org'))!;
      const history = await ctx.supporters.eventsFor(projection.id);
      const withdrawn = {
        ...history[0]!,
        id: 'withdrawn',
        type: 'consent.withdrawn' as const,
        occurred_at: new Date(clock.now().getTime() + 1000).toISOString(),
      };
      await ctx.supporters.appendEvent({ ...withdrawn, supporter_id: projection.id });
      await ctx.supporters.saveProjection(rebuildProjection([...history, withdrawn])!);
    });
    const source = confirmationMailSource({
      ...deps(),
      signer: uow.signer,
      tenants: new MemoryTenants([probeTenant(TENANT)]),
      platform: { platformOrigin: 'https://example.org', siteUrlMode: 'path' },
    });
    expect(await source(event)).toBeNull();
    const mail = events()[0]!;
    await formMailSubscriber({
      ...deps(),
      mailer: {
        async send() {
          throw new Error('timeout');
        },
        async lookup() {
          return null;
        },
      },
    }).handle(mail);
    await uow.run(admin, (ctx) =>
      ctx.mailSends.abandon(`${FORM_MAIL_SUBSCRIBER}:${mail.id}`, clock.now())
    );
    expect(
      await invoker.run(useCases.replayFormMail, admin, {
        submissionId: mail.props['submissionId'] as string,
        eventId: mail.id,
      })
    ).toEqual({ scheduled: false });
  });
  it('erases whole personalised mail bodies, not only recognised email addresses', async () => {
    await submit('erase-body@example.org', {
      contact_only: false,
      consent: true,
      message: 'Private biography and phone',
    });
    const original = structuredClone(events()[0]!);
    const signup = uow.store.outbox.find((e) => e.type === 'newsletter.subscribed')!;
    await supporterIngestSubscriber(uow).handle(signup);
    await uow.run(admin, async (ctx) => {
      const supporter = (await ctx.supporters.getProjection('erase-body@example.org'))!;
      await ctx.erasures.register(supporter.id, supporter.email);
      await ctx.erasures.apply();
    });
    const erased = events()[0]!;
    expect(erased.props).toEqual({});
    expect(signup.props).not.toHaveProperty('confirmationCopy');
    expect(await formMailSource(deps())(erased)).toBeNull();
    expect(await formMailSource(deps())(original)).toBeNull();
  });
  it('keeps a signature waiting on its own confirmation after consent was confirmed elsewhere', async () => {
    // B2 review: the participation link waits on the signature, not on consent; R1: a link that
    // confirms only a signature uses the built-in participation copy, not the form's own
    // subscription copy, which this form has configured.
    const editor = principal({
      capabilities: ['content:read', 'content:write', 'content:publish', 'forms:write'],
    });
    const campaign = await invoker.run(useCases.composeCampaign, editor, {
      kind: 'petition',
      title: { en: 'Sign' },
      defaultLocale: 'en',
      locales: ['en'],
    });
    const formId = campaign.formId!;
    const { item } = await invoker.run(useCases.getItem, editor, {
      itemId: campaign.landingItemId,
    });
    await invoker.run(useCases.publishItem, editor, {
      itemId: item.id,
      revisionId: item.latestRevisionId,
      locale: 'en',
    });
    await invoker.run(useCases.openCampaign, editor, {
      campaignId: campaign.id,
      baseUpdatedAt: campaign.updatedAt,
    });
    const settings = probeFormMail(FORM);
    settings.forms.push({ ...settings.forms[0]!, formId, actions: [] });
    await configure(settings);
    const signed = await invoker.run(useCases.submitForm, admin, {
      formId,
      locale: 'en',
      values: { email: 'signer@example.org', consent: false },
    });
    if (signed.status !== 'accepted') throw new Error(JSON.stringify(signed));
    const requested = uow.store.outbox.find((e) => e.type === PARTICIPATION_REQUESTED)!;
    expect(requested.props['confirmationCopy']).toBeUndefined();
    // Consent confirmed elsewhere: a provider, or another link, set the consent fact.
    await uow.run(admin, (ctx) => ctx.submissions.confirm(signed.submissionId, clock.now()));
    const source = confirmationMailSource({
      ...deps(),
      signer: uow.signer,
      tenants: new MemoryTenants([probeTenant(TENANT)]),
      platform: { platformOrigin: 'https://example.org', siteUrlMode: 'path' },
    });
    const message = await source(requested);
    expect(message?.subject).toBe('Confirm your participation with Probe');
    expect(message?.text).not.toContain('Please confirm.');
    expect(message?.text).toContain('/confirm?token=');
    // Its own fact set: the participation link has nothing left to send.
    await uow.run(admin, (ctx) =>
      ctx.submissions.confirmParticipation(signed.submissionId, clock.now())
    );
    expect(await source(requested)).toBeNull();
  });
  it('does not resolve an inapplicable confirmation template for a contact-only submission', async () => {
    const settings = probeFormMail(FORM);
    settings.forms[0]!.confirmation!.override!.text!.en = '{{field:message}}';
    await configure(settings);
    await submit('contact-only@example.org', { topic: 'other' });
    expect(events()).toHaveLength(1);
    expect(uow.store.outbox.some((e) => e.type === 'newsletter.subscribed')).toBe(false);
  });
  it('enforces persistent tenant reservations and rolls them into the next UTC month', async () => {
    const limited = { ...admin, entitlements: { ...admin.entitlements, 'mail.monthly_max': 1 } };
    const input = (email: string) => ({
      formId: FORM,
      locale: 'en',
      values: { email, contact_only: true, topic: 'other' },
    });
    await invoker.run(useCases.submitForm, limited, input('first@example.org'));
    await expect(
      invoker.run(useCases.submitForm, limited, input('second@example.org'))
    ).rejects.toMatchObject({ code: 'limit_exceeded' });
    // A soft limit lets form mail run on to its ceiling and refuses there.
    const soft = {
      ...admin,
      entitlements: {
        ...limited.entitlements,
        soft_limits: ['mail.monthly_max' as const],
        'mail.monthly_ceiling': 2,
      },
    };
    expect(await invoker.run(useCases.submitForm, soft, input('soft@example.org'))).toMatchObject({
      status: 'accepted',
    });
    await expect(
      invoker.run(useCases.submitForm, soft, input('fourth@example.org'))
    ).rejects.toMatchObject({ code: 'limit_exceeded' });
    clock.advance(32 * 24 * 3600 * 1000);
    expect(
      await invoker.run(useCases.submitForm, limited, input('third@example.org'))
    ).toMatchObject({ status: 'accepted' });
  });
});
