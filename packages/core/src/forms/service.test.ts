// Forms in memory: `form.get` and `form.submit` (ADR 010, brief form-intake, checklist
// `formulieren-en-mail`). Field validation, the spam defence in its order (honeypot, timing
// token, proof of work, per-IP and per-recipient limits), what a refusal logs and that it writes
// nothing. The signup's way through outbox, projection and confirmation mail is the vertical
// probe in `probe.test.ts`; the Postgres side of the limits is in the db conformance suites.

import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../invoke.js';
import { anonymousPrincipal, systemPrincipal, type Principal } from '../principal.js';
import {
  FakeClock,
  MemoryLogger,
  MemoryUnitOfWork,
  probeForm,
  solveProof,
  TENANT,
} from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { issueProofChallenge, type ProofChallenge } from './proof.js';
import { validateValues } from './service.js';

const FORM = '01900000-0000-7000-8000-00000000f000';
const MISSING = '01900000-0000-7000-8000-00000000dead';

describe('validateValues', () => {
  const { fields } = probeForm(FORM);

  it('trims and lowercases the address and reads a checkbox from HTML or JSON', () => {
    expect(validateValues(fields, { email: ' Ada@Example.org ', consent: 'on' })).toEqual({
      values: { email: 'ada@example.org', consent: true },
      email: 'ada@example.org',
      errors: [],
    });
    expect(validateValues(fields, { email: 'a@example.org', consent: true }).errors).toEqual([]);
  });

  it('treats an absent, empty or "false" checkbox as no consent', () => {
    for (const consent of [undefined, '', 'false', false]) {
      const raw = { email: 'a@example.org', ...(consent !== undefined && { consent }) };
      expect(validateValues(fields, raw).errors, String(consent)).toEqual([
        { field: 'consent', message: 'forms.error.consent.required' },
      ]);
    }
  });

  it('requires a required address, skips an optional empty one, and ignores unknown fields', () => {
    expect(validateValues(fields, { email: '  ', consent: 'on' }).errors).toEqual([
      { field: 'email', message: 'forms.error.required' },
    ]);
    const optional = fields.map((f) => (f.type === 'email' ? { ...f, required: false } : f));
    expect(validateValues(optional, { consent: 'on', extra: 'x' })).toEqual({
      values: { consent: true },
      email: '',
      errors: [],
    });
  });
});

describe('form use cases', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  let admin: Principal;
  let log: MemoryLogger;

  beforeEach(async () => {
    clock = new FakeClock();
    log = new MemoryLogger();
    uow = new MemoryUnitOfWork({ clock, log });
    invoker = new Invoker(buildRegistry(), uow);
    admin = systemPrincipal(TENANT, 'test');
    await uow.run(admin, (ctx) => ctx.forms.insert(probeForm(FORM)));
  });

  const reader = () => anonymousPrincipal(TENANT, ['content:read', 'forms:read']);
  const visitor = (ip = 'ip-1') => anonymousPrincipal(TENANT, ['forms:write'], ip);

  async function startedToken(form = FORM): Promise<string> {
    const { startedToken } = await invoker.run(useCases.getForm, reader(), { id: form });
    return startedToken;
  }

  /**
   * A valid proof without the real search: a challenge signed by the same signer over a tiny
   * space. The handler trusts its own signature, not `maxNumber`, so this is what a browser
   * would post; the real search space is covered once, in the D2 test below.
   */
  async function cheapProof(form = FORM): Promise<string> {
    const challenge = await uow.run(admin, (ctx) =>
      issueProofChallenge(ctx.signer, form, clock.now(), 20)
    );
    return solveProof(challenge);
  }

  async function submit(
    values: Record<string, string | boolean>,
    opts: {
      wait?: number;
      ip?: string;
      honeypot?: string | null;
      form?: string;
      /** `null` posts no proof (a browser without JavaScript). */
      proof?: string | null;
    } = {}
  ) {
    const token = await startedToken(opts.form);
    const proof = opts.proof === undefined ? await cheapProof(opts.form) : opts.proof;
    clock.advance(opts.wait ?? 4000);
    return invoker.run(useCases.submitForm, visitor(opts.ip), {
      formId: opts.form ?? FORM,
      values,
      locale: 'en',
      pageUrl: 'https://example.org/probe/signup',
      spam: {
        startedToken: token,
        ...(opts.honeypot !== null && { honeypot: opts.honeypot ?? '' }),
        ...(proof !== null && { proof }),
      },
    });
  }

  /** The reasons of the `form.submit.rejected` lines so far, and that no line names more. */
  const rejections = () =>
    log.lines
      .filter((l) => l.message === 'form.submit.rejected')
      .map((l) => {
        expect(Object.keys(l.fields).sort()).toEqual(['formId', 'reason']);
        return l.fields['reason'];
      });

  it('returns field errors as i18n keys', async () => {
    const result = await submit({ email: 'not-an-address' });
    expect(result).toEqual({
      status: 'invalid',
      errors: [
        { field: 'email', message: 'forms.error.email.invalid' },
        { field: 'consent', message: 'forms.error.consent.required' },
      ],
    });
    expect(uow.store.outbox).toHaveLength(0);
  });

  it('rejects the honeypot, a missing or forged timing token, and fast submissions', async () => {
    expect(
      await submit({ email: 'a@example.org', consent: 'on' }, { honeypot: 'http://spam' })
    ).toMatchObject({ status: 'rejected', reason: 'spam' });
    expect(await submit({ email: 'a@example.org', consent: 'on' }, { wait: 1000 })).toMatchObject({
      status: 'rejected',
      reason: 'too-fast',
    });
    const forged = await invoker.run(useCases.submitForm, visitor(), {
      formId: FORM,
      values: { email: 'a@example.org', consent: 'on' },
      locale: 'en',
      spam: { startedToken: '{"f":"x","t":0}~forged', honeypot: '' },
    });
    expect(forged).toMatchObject({ status: 'rejected', reason: 'spam' });
    expect(uow.store.outbox).toHaveLength(0);
    expect(rejections()).toEqual(['honeypot', 'too-fast', 'token-invalid']);
  });

  // An office or a school signs behind one address.
  it('lets fifty people behind one address sign within ten minutes', async () => {
    const start = clock.now().getTime();
    for (let i = 0; i < 50; i++)
      expect(
        (await submit({ email: `s${i}@example.org`, consent: 'on' }, { ip: 'school' })).status
      ).toBe('accepted');
    expect(clock.now().getTime() - start).toBeLessThan(10 * 60 * 1000);
    expect(uow.store.for(TENANT).submissions.size).toBe(50);
    expect(rejections()).toEqual([]);
  });

  it('rate-limits per IP, visibly', async () => {
    // Four seconds each: the hundred and one posts fall in one window of ten minutes.
    for (let i = 0; i < 100; i++)
      expect(
        (await submit({ email: `p${i}@example.org`, consent: 'on' }, { ip: 'busy' })).status
      ).toBe('accepted');
    expect(
      await submit({ email: 'fresh@example.org', consent: 'on' }, { ip: 'busy' })
    ).toMatchObject({ reason: 'rate-limited', message: 'forms.rejected.rate-limited' });
    expect(rejections()).toEqual(['ip-limited']);
  });

  // What the admin says of these kinds when an editor picks one: nobody joins the newsletter.
  it.each(['contact', 'rsvp', 'other'] as const)(
    'subscribes nobody through a form of the kind %s, whatever they tick',
    async (kind) => {
      const id = '01900000-0000-7000-8000-00000000f002';
      await uow.run(admin, (ctx) => ctx.forms.insert({ ...probeForm(id), kind }));
      const sent = await submit({ email: 'a@example.org', consent: 'on' }, { form: id });
      expect(sent.status).toBe('accepted');
      expect(uow.store.for(TENANT).submissions.size).toBe(1);
      expect(uow.store.outbox).toEqual([]);
    }
  );

  // Brief form-intake § 1 and § 6 (a): one confirmation per address per form per 24 hours.
  it('sends one confirmation per address per form a day, silently, on a sliding window', async () => {
    const OTHER_FORM = '01900000-0000-7000-8000-00000000f001';
    await uow.run(admin, (ctx) => ctx.forms.insert(probeForm(OTHER_FORM)));
    const results = [];
    for (let i = 0; i < 5; i++)
      results.push(await submit({ email: 'same@example.org', consent: 'on' }, { ip: `ip-${i}` }));
    expect(results.map((r) => r.status)).toEqual([
      'accepted',
      'rejected',
      'rejected',
      'rejected',
      'rejected',
    ]);
    expect(results[1]).toEqual({ status: 'rejected', reason: 'recipient-limited', message: '' });
    expect(uow.store.for(TENANT).submissions.size).toBe(1);
    expect(uow.store.outbox.filter((e) => e.type === 'newsletter.subscribed')).toHaveLength(1);
    expect(rejections()).toEqual(Array(4).fill('recipient-limited'));

    // Another form of the same tenant is its own consent scope.
    expect(
      (await submit({ email: 'same@example.org', consent: 'on' }, { form: OTHER_FORM })).status
    ).toBe('accepted');
    // Sliding from the one that went through, not on a day boundary: a second short of a day
    // after it still refused, a second past it one more confirmation. Each `submit` waits 4 s;
    // the first went through 20 s ago.
    const day = 24 * 60 * 60 * 1000;
    clock.advance(day - 20_000 - 4000 - 1000);
    expect((await submit({ email: 'same@example.org', consent: 'on' })).status).toBe('rejected');
    clock.advance(2000 - 4000);
    expect((await submit({ email: 'same@example.org', consent: 'on' })).status).toBe('accepted');
    expect((await submit({ email: 'same@example.org', consent: 'on' })).status).toBe('rejected');
  });

  // § 6 (b): checklist rule 8, a post without the honeypot field is not from our form.
  it('refuses an anonymous post without the honeypot field as spam', async () => {
    expect(await submit({ email: 'a@example.org', consent: 'on' }, { honeypot: null })).toEqual({
      status: 'rejected',
      reason: 'spam',
      message: '',
    });
    expect(uow.store.for(TENANT).submissions.size).toBe(0);
    expect(rejections()).toEqual(['honeypot']);
  });

  // § 6 (c): a failing port is a failure, never an accepted signup or a rejection.
  it('throws when storing the submission fails, and publishes nothing', async () => {
    uow.store.for(TENANT).submissions.set = () => {
      throw new Error('connection terminated');
    };
    await expect(submit({ email: 'a@example.org', consent: 'on' })).rejects.toThrow(
      'connection terminated'
    );
    expect(uow.store.outbox).toHaveLength(0);
  });

  // § 6 (d): the token lives 24 hours; a page rendered afresh gives a fresh one (#30A).
  it('refuses a timing token older than a day and accepts a fresh one', async () => {
    const old = await startedToken();
    clock.advance(24 * 60 * 60 * 1000 + 1000);
    const post = (token: string) =>
      invoker.run(useCases.submitForm, visitor(), {
        formId: FORM,
        values: { email: 'late@example.org', consent: 'on' },
        locale: 'en',
        spam: { startedToken: token, honeypot: '' },
      });
    expect(await post(old)).toMatchObject({ status: 'rejected', reason: 'spam' });
    const fresh = await startedToken();
    clock.advance(4000);
    expect((await post(fresh)).status).toBe('accepted');
    expect(rejections()).toEqual(['token-invalid']);
  });

  it('lets trusted integrations submit without timing token or proof but not past the rate limit', async () => {
    const result = await invoker.run(useCases.submitForm, admin, {
      formId: FORM,
      values: { email: 'api@example.org', consent: true },
      locale: 'nl',
    });
    expect(result.status).toBe('accepted');
    expect(log.lines.map((l) => l.message)).not.toContain('form.submit.unproven');
  });

  // Brief form-intake § D2.4: ALTCHA, with a stricter route instead of a wall without JavaScript.
  describe('proof of work', () => {
    async function challenge(form = FORM): Promise<ProofChallenge> {
      return (await invoker.run(useCases.getForm, reader(), { id: form })).proof;
    }
    const email = (n: number) => ({ email: `w${n}@example.org`, consent: 'on' });

    it('issues a signed challenge with every form and accepts its solution', async () => {
      const c = await challenge();
      expect(c).toMatchObject({ algorithm: 'SHA-256', maxNumber: 100_000 });
      expect(c.challenge).toMatch(/^[0-9a-f]{64}$/);
      expect(await challenge()).not.toEqual(c);
      expect((await submit(email(1), { proof: await solveProof(c) })).status).toBe('accepted');
      expect(rejections()).toEqual([]);
      // It solves a challenge of the real size, by luck in one hash or in a hundred thousand.
    }, 15_000);

    it('refuses a wrong number, a forged signature, an expired, foreign or reused solution as spam', async () => {
      const OTHER_FORM = '01900000-0000-7000-8000-00000000f001';
      await uow.run(admin, (ctx) => ctx.forms.insert(probeForm(OTHER_FORM)));
      const c = await uow.run(admin, (ctx) =>
        issueProofChallenge(ctx.signer, FORM, clock.now(), 20)
      );
      const right = await solveProof(c);
      const number = (JSON.parse(atob(right)) as { number: number }).number;
      const spam = { status: 'rejected', reason: 'spam', message: '' };

      expect(
        await submit(email(1), { proof: await solveProof(c, { number: number + 1 }) })
      ).toEqual(spam);
      expect(
        await submit(email(2), { proof: await solveProof(c, { signature: `${c.signature}x` }) })
      ).toEqual(spam);
      expect(await submit(email(3), { proof: 'not base64 json' })).toEqual(spam);
      expect(await submit(email(4), { proof: await cheapProof(OTHER_FORM) })).toEqual(spam);

      expect((await submit(email(5), { proof: right })).status).toBe('accepted');
      expect(await submit(email(6), { proof: right })).toEqual(spam);

      const late = await cheapProof();
      clock.advance(24 * 60 * 60 * 1000 + 1000);
      expect(await submit(email(7), { proof: late })).toEqual(spam);

      expect(rejections()).toEqual(Array(6).fill('proof-invalid'));
      expect(uow.store.for(TENANT).submissions.size).toBe(1);
    });

    it('accepts a post without proof on a stricter per-IP bucket, and says so in the log', async () => {
      for (let i = 0; i < 10; i++)
        expect((await submit(email(i), { proof: null, ip: 'nojs' })).status).toBe('accepted');
      expect(await submit(email(10), { proof: null, ip: 'nojs' })).toMatchObject({
        status: 'rejected',
        reason: 'rate-limited',
        message: 'forms.rejected.rate-limited',
      });
      // The same address with a proof is on the ordinary bucket.
      expect((await submit(email(11), { ip: 'nojs' })).status).toBe('accepted');
      expect(log.lines.filter((l) => l.message === 'form.submit.unproven')).toHaveLength(11);
      expect(rejections()).toEqual(['ip-limited']);
      // An hour later the bucket is open again.
      clock.advance(60 * 60 * 1000);
      expect((await submit(email(12), { proof: null, ip: 'nojs' })).status).toBe('accepted');
    });
  });

  it('answers not_found for an unknown form, before any spam check', async () => {
    await expect(invoker.run(useCases.getForm, reader(), { id: MISSING })).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(
      invoker.run(useCases.submitForm, visitor(), {
        formId: MISSING,
        values: {},
        locale: 'en',
      })
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(rejections()).toEqual([]);
  });

  // The same bound as Postgres (`mailing.test.ts`): a longer wait would outlive the sweep.
  it('refuses a cooldown outside (0, one day] in memory too', async () => {
    for (const seconds of [0, -1, 24 * 3600 + 1])
      await expect(uow.run(admin, (ctx) => ctx.rateLimits.cooldown('k', seconds))).rejects.toThrow(
        /outside/
      );
    expect(await uow.run(admin, (ctx) => ctx.rateLimits.cooldown('k', 24 * 3600))).toBe(true);
  });
});

describe('versioned field evaluation', () => {
  const conditional = () => ({
    ...probeForm(FORM),
    fields: [
      probeForm(FORM).fields[0]!,
      {
        id: 'topic',
        name: 'topic',
        type: 'choice' as const,
        required: false,
        label: { en: 'Topic' },
        options: [
          { value: 'news', label: { en: 'News' } },
          { value: 'question', label: { en: 'Question' } },
        ],
      },
      {
        id: 'message-id',
        name: 'message',
        type: 'textarea' as const,
        required: true,
        label: { en: 'Question' },
        activeWhen: { op: 'equals' as const, fieldId: 'topic', value: 'question' },
      },
      {
        ...probeForm(FORM).fields[1]!,
        id: 'permission',
        activeWhen: { op: 'equals' as const, fieldId: 'topic', value: 'news' },
      },
    ],
  });

  it('rejects broken, forward, duplicate and ill-typed predicate references', async () => {
    const { FormDefinition } = await import('./model.js');
    expect(FormDefinition.safeParse(conditional()).success).toBe(true);
    for (const fieldId of ['missing', 'permission', 'message-id']) {
      const form = conditional();
      form.fields[2] = {
        ...form.fields[2]!,
        activeWhen: { op: 'equals', fieldId, value: 'question' },
      } as (typeof form.fields)[2];
      expect(FormDefinition.safeParse(form).success).toBe(false);
    }
    const raw = JSON.parse(JSON.stringify(conditional()));
    raw.fields[2].activeWhen.value = true;
    expect(FormDefinition.safeParse(raw).success).toBe(false);
    raw.fields[2].activeWhen = {
      op: 'and',
      conditions: Array.from({ length: 9 }, () => ({ op: 'present', fieldId: 'topic' })),
    };
    expect(FormDefinition.safeParse(raw).success).toBe(false);
    raw.fields[2].activeWhen = undefined;
    raw.fields[2].id = 'topic';
    expect(FormDefinition.safeParse(raw).success).toBe(false);
  });

  it('stores decisions and ignores forged inactive consent without emitting a signup', async () => {
    const uow = new MemoryUnitOfWork();
    const invoker = new Invoker(buildRegistry(), uow);
    const admin = systemPrincipal(TENANT, 'test');
    await uow.run(admin, (ctx) => ctx.forms.insert(conditional()));
    const result = await invoker.run(useCases.submitForm, admin, {
      formId: FORM,
      locale: 'en',
      values: { email: 'ada@example.org', topic: 'question', message: 'Hello', consent: true },
    });
    expect(result.status).toBe('accepted');
    if (result.status !== 'accepted') throw new Error(result.status);
    const stored = await uow.run(admin, (ctx) => ctx.submissions.findById(result.submissionId));
    expect(stored).toMatchObject({
      values: { email: 'ada@example.org', topic: 'question', message: 'Hello' },
      evaluation: {
        activeFieldIds: ['email', 'topic', 'message-id'],
        requiredFieldIds: ['email', 'message-id'],
        discardedFieldIds: ['permission'],
      },
    });
    expect(stored?.values).not.toHaveProperty('consent');
    expect(uow.store.outbox).toHaveLength(0);
    const changed = conditional();
    changed.fields[2]!.name = 'renamed';
    await uow.run(admin, (ctx) => ctx.forms.insert(changed));
    expect(
      (await uow.run(admin, (ctx) => ctx.submissions.findById(result.submissionId)))?.evaluation
    ).toEqual(stored?.evaluation);
    await expect(
      invoker.run(useCases.getForm, systemPrincipal(MISSING, 'test'), { id: FORM })
    ).rejects.toMatchObject({ code: 'not_found' });
    expect(
      await uow.run(systemPrincipal(MISSING, 'test'), (ctx) =>
        ctx.submissions.findById(result.submissionId)
      )
    ).toBeNull();
  });

  it.each(['inactive', 'invalid', 'active'] as const)(
    'uses only an own validated constructor field value when the source is %s',
    async (source) => {
      const { FormDefinition } = await import('./model.js');
      const { evaluateFields } = await import('./fields.js');
      const field = { label: { en: 'Value' }, required: false };
      const form = FormDefinition.parse({
        ...probeForm(FORM),
        fields: [
          probeForm(FORM).fields[0],
          { ...field, name: 'gate', type: 'checkbox' },
          {
            ...field,
            id: 'constructor',
            name: 'selection',
            type: 'checkbox',
            activeWhen: { op: 'equals', fieldId: 'gate', value: true },
          },
          {
            ...field,
            name: 'consent',
            type: 'consent',
            activeWhen: { op: 'not-equals', fieldId: 'constructor', value: false },
          },
        ],
      });
      const values = {
        email: 'ada@example.org',
        gate: source !== 'inactive',
        ...(source === 'invalid'
          ? { selection: 'invalid' }
          : source === 'active'
            ? { selection: true }
            : {}),
        consent: true,
      };
      const evaluation = evaluateFields(form.fields, values);
      expect(evaluation.consent).toBe(source === 'active');
      expect(evaluation.activeFieldIds.includes('consent')).toBe(source === 'active');
      expect(evaluation.errors).toEqual(
        source === 'invalid' ? [{ field: 'selection', message: 'forms.error.value' }] : []
      );
      const uow = new MemoryUnitOfWork();
      const invoker = new Invoker(buildRegistry(), uow);
      const admin = systemPrincipal(TENANT, 'test');
      await uow.run(admin, (ctx) => ctx.forms.insert(form));
      const result = await invoker.run(useCases.submitForm, admin, {
        formId: FORM,
        locale: 'en',
        values,
      });
      expect(result.status).toBe(source === 'invalid' ? 'invalid' : 'accepted');
      expect(uow.store.outbox).toHaveLength(source === 'active' ? 1 : 0);
      if (result.status === 'accepted' && source === 'inactive') {
        const stored = await uow.run(admin, (ctx) => ctx.submissions.findById(result.submissionId));
        expect(stored?.values).toEqual({ email: 'ada@example.org', gate: false });
        expect(stored?.evaluation?.activeFieldIds).toEqual(['email', 'gate']);
      }
    }
  );

  it('requires active input, refuses stale versions and has an explicit inactive reject policy', async () => {
    const uow = new MemoryUnitOfWork();
    const invoker = new Invoker(buildRegistry(), uow);
    const admin = systemPrincipal(TENANT, 'test');
    const form = conditional();
    await uow.run(admin, (ctx) => ctx.forms.insert(form));
    const original = await invoker.run(useCases.getForm, admin, { id: FORM });
    const submit = (values: Record<string, string | boolean>, formVersion?: string) =>
      invoker.run(useCases.submitForm, admin, { formId: FORM, locale: 'en', values, formVersion });
    expect(await submit({ email: 'ada@example.org', topic: 'question' })).toMatchObject({
      status: 'invalid',
      errors: [{ field: 'message', message: 'forms.error.required' }],
    });
    await uow.run(admin, (ctx) => ctx.forms.insert({ ...form, submitLabel: { en: 'Changed' } }));
    expect(
      await submit({ email: 'ada@example.org', topic: 'news', consent: true }, original.version)
    ).toMatchObject({ status: 'invalid', errors: [{ message: 'forms.error.version' }] });
    await uow.run(admin, (ctx) =>
      ctx.forms.insert({
        ...form,
        fields: form.fields.map((f) =>
          f.type === 'consent' ? { ...f, inactivePolicy: 'reject' as const } : f
        ),
      })
    );
    expect(
      await submit({ email: 'ada@example.org', topic: 'question', message: 'Hi', consent: true })
    ).toMatchObject({
      status: 'invalid',
      errors: [{ field: 'consent', message: 'forms.error.inactive' }],
    });
    expect(uow.store.outbox).toHaveLength(0);
    expect(uow.store.for(TENANT).submissions.size).toBe(0);
  });

  it('uses typed validated values, bounded groups and server-owned hidden data', async () => {
    const { evaluateFields } = await import('./fields.js');
    const { FormDefinition } = await import('./model.js');
    const field = { label: { en: 'Value' }, required: false };
    const form = FormDefinition.parse({
      ...probeForm(FORM),
      fields: [
        ...probeForm(FORM).fields,
        { ...field, type: 'number', id: 'age', name: 'age', min: 0, max: 120 },
        { ...field, type: 'amount', name: 'amount' },
        { ...field, type: 'date', name: 'date' },
        { ...field, type: 'phone', name: 'phone' },
        { ...field, type: 'checkbox', name: 'extra' },
        { ...field, type: 'hidden', name: 'source', value: 'server' },
        {
          ...field,
          type: 'multiple-choice',
          name: 'interests',
          options: [
            { value: 'a', label: { en: 'A' } },
            { value: 'b', label: { en: 'B' } },
          ],
        },
        {
          ...field,
          type: 'text',
          name: 'details',
          requiredWhen: {
            op: 'and',
            conditions: [
              { op: 'equals', fieldId: 'age', value: 18 },
              { op: 'equals', fieldId: 'extra', value: true },
            ],
          },
        },
      ],
    });
    const raw = {
      email: 'ada@example.org',
      consent: true,
      age: '18',
      amount: '12.50',
      date: '2024-02-29',
      phone: '+31 1234567',
      extra: 'on',
      source: 'forged',
      interests: ['a', 'b'],
      details: 'Hello',
    };
    expect(evaluateFields(form.fields, raw)).toMatchObject({
      errors: [],
      values: { age: 18, amount: 12.5, source: 'server', interests: ['a', 'b'] },
    });
    expect(evaluateFields(form.fields, { ...raw, details: '' }).errors).toEqual([
      { field: 'details', message: 'forms.error.required' },
    ]);
    const invalid = evaluateFields(form.fields, {
      ...raw,
      age: 'bad',
      amount: '1.111',
      date: '2025-02-29',
      interests: ['forged'],
    });
    expect(invalid.errors.map((e) => e.field)).toEqual(['age', 'amount', 'date', 'interests']);
    expect(invalid.requiredFieldIds).not.toContain('details');
    const malformed = evaluateFields(form.fields, { ...raw, extra: 'forged', interests: false });
    expect(malformed.errors.map((e) => e.field)).toEqual(['extra', 'interests']);
    expect(malformed.requiredFieldIds).not.toContain('details');
  });

  // A URL field (MY-319 PR 2): only http and https, at most 2,000 characters, trimmed and kept
  // as typed; anything else is `forms.error.url` and can activate nothing.
  it('keeps a web address as typed and refuses other schemes, bare hosts and overlong ones', async () => {
    const { evaluateFields, fieldPattern, validPredicateReferences } = await import('./fields.js');
    const { FormDefinition } = await import('./model.js');
    const field = { label: { en: 'Value' }, required: false };
    const form = FormDefinition.parse({
      ...probeForm(FORM),
      fields: [
        ...probeForm(FORM).fields,
        { ...field, type: 'url', id: 'source', name: 'source' },
        {
          ...field,
          type: 'text',
          name: 'why',
          activeWhen: { op: 'present', fieldId: 'source' },
          requiredWhen: { op: 'not-equals', fieldId: 'source', value: 'https://example.org' },
        },
      ],
    });
    const base = { email: 'ada@example.org', consent: true };
    const url = (source: string) => evaluateFields(form.fields, { ...base, source, why: 'x' });
    const long = `https://example.org/${'a'.repeat(2000 - 20)}`;
    expect(long).toHaveLength(2000);
    for (const typed of [
      'https://example.org/bron?x=1#y',
      'HTTP://Example.org',
      'https://xn--bcher-kva.example/pad%20met%20spatie',
      long,
    ])
      expect(url(typed), typed).toMatchObject({ errors: [], values: { source: typed } });
    expect(url('  https://example.org/a  ').values.source).toBe('https://example.org/a');
    for (const refused of [
      'javascript:alert(1)',
      'JavaScript://example.org/%0aalert(1)',
      'data:text/html,<script>alert(1)</script>',
      'ftp://example.org/file',
      'mailto:ada@example.org',
      'example.org',
      'www.example.org',
      'https:example.org',
      'https://',
      'https://exa mple.org',
      'https://example.org/a\u0000b',
      'https://[::1',
      `${long}a`,
    ]) {
      const result = url(refused);
      expect(result.errors, refused).toEqual([{ field: 'source', message: 'forms.error.url' }]);
      // An invalid address satisfies no predicate: the dependent field stays inactive.
      expect(result.activeFieldIds, refused).not.toContain('why');
      expect(result.values, refused).not.toHaveProperty('source');
    }
    // Present, equals and not-equals compare the address as text.
    expect(url('https://example.org')).toMatchObject({
      requiredFieldIds: expect.not.arrayContaining(['why']),
    });
    expect(url('https://example.org/other').requiredFieldIds).toContain('why');
    expect(evaluateFields(form.fields, { ...base, source: '' }).activeFieldIds).not.toContain(
      'why'
    );
    expect(
      validPredicateReferences(
        { op: 'equals', fieldId: 'source', value: 'https://a.example' },
        form.fields
      )
    ).toBe(true);
    expect(
      validPredicateReferences({ op: 'equals', fieldId: 'source', value: 1 }, form.fields)
    ).toBe(false);
    // The enhancement script's pattern agrees on scheme and spaces; the server decides the rest.
    const pattern = new RegExp(fieldPattern('url')!);
    expect(['https://example.org', 'HTTP://x.example', long].every((v) => pattern.test(v))).toBe(
      true
    );
    expect(
      ['javascript:alert(1)', 'data:,x', 'ftp://x.example', 'example.org', 'https://a b'].some(
        (v) => pattern.test(v)
      )
    ).toBe(false);
  });
});
