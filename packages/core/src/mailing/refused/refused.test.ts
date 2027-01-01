// Mail the provider refuses with certainty (docs/reference/mail.md § Refused): it waits in the
// queue, costs no attempt, and leaves exactly once when the provider takes mail again. The
// provider stub is the outside world; the jobs run as the worker would run them, by their `next`.

import { beforeEach, describe, expect, it } from 'vitest';
import { Invoker } from '../../invoke.js';
import type { DomainEvent } from '../../ports.js';
import { anonymousPrincipal, systemPrincipal } from '../../principal.js';
import {
  FakeClock,
  MemoryTenants,
  MemoryUnitOfWork,
  TENANT,
  adminOf,
  principal,
  probeForm,
  probeTenant,
} from '../../testing/index.js';
import { buildRegistry, useCases } from '../../use-cases.js';
import {
  CONFIRMATION_SUBSCRIBER,
  allowNewSignup,
  confirmationMailSource,
  confirmationMailSubscriber,
  type ConfirmationMailDeps,
} from '../confirmation.js';
import {
  FIRST_PAUSE_MS,
  LONGEST_PAUSE_MS,
  PausingMailer,
  REFUSALS_BEFORE_PAUSE,
  SitePausingMailer,
} from './pausing-mailer.js';
import { SplitMailer } from './split-mailer.js';
import {
  MailRefusedError,
  type MailFeedback,
  type MailMessage,
  type MailWindow,
  type Mailer,
} from '../ports.js';
import {
  LISTING_PROOF_MS,
  MAX_SEND_ATTEMPTS,
  REFUSED_GIVE_UP_MS,
  REFUSED_MAX_WAIT_MS,
  RECONCILE_INTERVAL_MS,
  reconcileMail,
  refusedRetryAt,
} from '../send-attempts.js';

const HOUR = 60 * 60 * 1000;
const FORM = '01900000-0000-7000-8000-00000000f397';

/** `refuse`: takes nothing and says so. `fail`: a 5xx. `lose`: takes it, the answer is lost. */
class Provider implements Mailer, MailFeedback {
  mode: 'ok' | 'refuse' | 'fail' | 'lose' = 'ok';
  /** The listing does not answer. */
  down = false;
  calls = 0;
  readonly accepted: { key: string; to: string; subject: string; at: Date }[] = [];
  lookups = 0;

  constructor(private readonly clock: FakeClock) {}

  async send(message: MailMessage, key: string) {
    this.calls++;
    if (this.mode === 'refuse') throw new MailRefusedError('TEM API 403: quotas_exceeded');
    if (this.mode === 'fail') throw new Error('TEM API 503: unavailable');
    const { email: to } = message.to;
    this.accepted.push({ key, to, subject: message.subject, at: this.clock.now() });
    if (this.mode === 'lose') throw new Error('aborted');
    return { providerId: `p${this.accepted.length}` };
  }

  async lookup(message: MailMessage, { since, until }: MailWindow) {
    this.lookups++;
    if (this.down) return null;
    const providerIds = this.accepted.flatMap((m, i) =>
      m.to === message.to.email && m.subject === message.subject && m.at >= since && m.at <= until
        ? [`p${i + 1}`]
        : []
    );
    return { providerIds };
  }

  async outcomes() {
    return [];
  }
}

describe('mail the provider refuses', () => {
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  let provider: Provider;
  let deps: ConfirmationMailDeps;
  const visitor = anonymousPrincipal(TENANT, ['forms:write'], 'ip');

  beforeEach(async () => {
    clock = new FakeClock();
    uow = new MemoryUnitOfWork({ clock });
    invoker = new Invoker(buildRegistry(), uow);
    provider = new Provider(clock);
    deps = {
      mailer: new PausingMailer(provider, clock),
      signer: uow.signer,
      clock,
      tenants: new MemoryTenants([probeTenant(TENANT)]),
      uow,
      from: { email: 'noreply@example.org' },
      platform: uow.platform,
    };
    await uow.run(systemPrincipal(TENANT, 'test'), (ctx) => ctx.forms.insert(probeForm(FORM)));
  });

  const intents = () => [...uow.store.for(TENANT).mailSends.values()];
  const events = () =>
    uow.store.outbox.filter((e) => e.type === 'newsletter.subscribed') as DomainEvent[];
  const signUp = (email: string) =>
    invoker.run(useCases.submitForm, adminOf(), {
      formId: FORM,
      values: { email, consent: true },
      locale: 'nl',
    });
  /** The outbox pass for the newest signup. */
  const deliver = () => confirmationMailSubscriber(deps).handle(events().at(-1)!);

  /** Runs every due `mail.reconcile` job, as `mailReconcileJob` does, until `ms` have passed. */
  async function work(ms: number, step = 5 * 60 * 1000): Promise<void> {
    const source = confirmationMailSource(deps);
    for (const end = clock.now().getTime() + ms; clock.now().getTime() < end; clock.advance(step))
      for (const job of [...uow.store.jobs]) {
        if (job.type !== 'mail.reconcile' || job.doneAt || job.runAt > clock.now()) continue;
        const { key, eventId } = job.payload as { key: string; eventId: string };
        const event = events().find((e) => e.id === eventId)!;
        const { next } = await reconcileMail(
          { ...deps, neverSent: (ctx) => allowNewSignup(ctx, event) },
          event,
          CONFIRMATION_SUBSCRIBER,
          await source(event, key),
          key
        );
        if (next) job.runAt = next;
        else job.doneAt = clock.now();
      }
  }

  it('sends every mail exactly once after a day of refusals, and gives none up', async () => {
    provider.mode = 'refuse';
    for (let i = 0; i < 40; i++) {
      await signUp(`day-${i}@example.org`);
      await deliver();
      clock.advance(10 * 60 * 1000);
    }
    await work(24 * HOUR);
    expect(provider.accepted).toHaveLength(0);
    expect(provider.lookups).toBe(0);
    expect(intents().every((m) => m.refusedAt && !m.abandonedAt && m.attempts === 0)).toBe(true);
    // Forty waiting mails cost at most about a call per pause, not a call each per round.
    expect(provider.calls).toBeLessThan(40 + (31 * HOUR) / LONGEST_PAUSE_MS);

    provider.mode = 'ok';
    await work(REFUSED_MAX_WAIT_MS + HOUR);
    expect(provider.accepted.map((m) => m.to).sort()).toEqual(
      Array.from({ length: 40 }, (_, i) => `day-${i}@example.org`).sort()
    );
    expect(intents().every((m) => m.sentAt && !m.abandonedAt && !m.refusedAt)).toBe(true);
    await work(24 * HOUR);
    expect(provider.accepted).toHaveLength(40);
  });

  it('keeps the careful route for an attempt with a lost answer after a refusal', async () => {
    provider.mode = 'refuse';
    await signUp('lost@example.org');
    await deliver();
    provider.mode = 'lose';
    await work(20 * 60 * 1000);
    expect(intents()[0]).toMatchObject({ refusedAt: null, sentAt: null, attempts: 1 });
    provider.mode = 'ok';
    await work(HOUR);
    // Found in the listing, not sent a second time.
    expect(provider.accepted).toHaveLength(1);
    expect(intents()[0]).toMatchObject({ providerId: 'p1' });
  });

  it('gives a mail up after a week, and one whose purpose has passed at once', async () => {
    provider.mode = 'refuse';
    await signUp('week@example.org');
    await deliver();
    await work(REFUSED_GIVE_UP_MS - 3 * HOUR);
    expect(intents()[0]!.abandonedAt).toBeNull();
    await work(6 * HOUR);
    expect(intents()[0]!.abandonedAt).not.toBeNull();

    await signUp('gone@example.org');
    await deliver();
    const { key } = intents()[1]!;
    const gone = await reconcileMail(deps, events().at(-1)!, CONFIRMATION_SUBSCRIBER, null, key);
    expect(gone).toEqual({});
    expect(intents()[1]!.abandonedAt).toEqual(clock.now());
  });

  it('waits as long as it has waited, between ten minutes and two hours', () => {
    const now = clock.now();
    const wait = (waited: number) =>
      refusedRetryAt(new Date(now.getTime() - waited), now).getTime() - now.getTime();
    expect([0, HOUR, 24 * HOUR].map(wait)).toEqual([
      RECONCILE_INTERVAL_MS,
      HOUR,
      REFUSED_MAX_WAIT_MS,
    ]);
  });

  describe('a mail that was given up', () => {
    const giveUp = async (email: string) => {
      provider.mode = 'fail';
      await signUp(email);
      await deliver();
      await work(2 * HOUR);
      expect(intents().at(-1)).toMatchObject({ attempts: MAX_SEND_ATTEMPTS, sentAt: null });
      expect(intents().at(-1)!.abandonedAt).not.toBeNull();
      provider.mode = 'ok';
    };

    it('lets the same address sign up again at once, when it never left', async () => {
      await giveUp('again@example.org');
      expect((await signUp('again@example.org')).status).toBe('accepted');
      await deliver();
      expect(provider.accepted.map((m) => m.to)).toEqual(['again@example.org']);
      // That one left, so the day of silence holds again.
      expect(await signUp('again@example.org')).toMatchObject({ reason: 'recipient-limited' });
    });

    it('goes out once when an administrator offers it again', async () => {
      await giveUp('offer@example.org');
      expect(await invoker.run(useCases.retryMail, adminOf(), {})).toEqual({ retried: 1 });
      await work(HOUR);
      expect(provider.accepted.map((m) => m.to)).toEqual(['offer@example.org']);
      expect(intents()[0]).toMatchObject({ abandonedAt: null, attempts: 1 });
      expect(await invoker.run(useCases.retryMail, adminOf(), {})).toEqual({ retried: 0 });
    });

    it('starts a new week for one that was refused for a week', async () => {
      provider.mode = 'refuse';
      await signUp('weeks@example.org');
      await deliver();
      await work(REFUSED_GIVE_UP_MS + 3 * HOUR);
      await invoker.run(useCases.retryMail, adminOf(), {});
      await work(24 * HOUR);
      expect(intents()[0]!.abandonedAt).toBeNull();
      provider.mode = 'ok';
      await work(3 * HOUR);
      expect(provider.accepted).toHaveLength(1);
    });

    it('is never sent blind: an outcome that stays unknown is given up again', async () => {
      provider.mode = 'lose';
      provider.down = true;
      await signUp('unsure@example.org');
      await deliver();
      await work(26 * HOUR);
      expect(intents()[0]!.abandonedAt).not.toBeNull();
      provider.mode = 'ok';
      await invoker.run(useCases.retryMail, adminOf(), {});
      await work(HOUR);
      expect(provider.calls).toBe(1);
      expect(intents()[0]!.abandonedAt).not.toBeNull();
      // Once the listing answers, offering it again finds the mail that did arrive.
      provider.down = false;
      await invoker.run(useCases.retryMail, adminOf(), {});
      await work(HOUR);
      expect(provider.calls).toBe(1);
      expect(intents()[0]).toMatchObject({ providerId: 'p1', abandonedAt: null });
    });

    it('is not sent when the listing no longer reaches back to its attempt', async () => {
      provider.mode = 'lose';
      provider.down = true;
      await signUp('old@example.org');
      await deliver();
      await work(26 * HOUR);
      clock.advance(LISTING_PROOF_MS);
      provider.mode = 'ok';
      provider.down = false;
      // What the provider forgot looks like what it never had.
      provider.accepted.length = 0;
      await invoker.run(useCases.retryMail, adminOf(), {});
      await work(HOUR);
      expect(provider.calls).toBe(1);
      expect(intents()[0]!.abandonedAt).not.toBeNull();
    });

    it('goes out after nearly two weeks too, when it provably never left', async () => {
      await giveUp('weeks-old@example.org');
      clock.advance(13 * 24 * HOUR);
      provider.down = true;
      await invoker.run(useCases.retryMail, adminOf(), {});
      await work(HOUR);
      expect(provider.accepted.map((m) => m.to)).toEqual(['weeks-old@example.org']);
    });

    it('is offered again by an administrator only', async () => {
      const editor = principal({ capabilities: ['content:write'] });
      for (const who of [editor, visitor])
        await expect(invoker.run(useCases.retryMail, who, {})).rejects.toMatchObject({
          code: 'forbidden',
        });
    });
  });

  it('shows on the status page as waiting, not as uncertain and not as attention', async () => {
    provider.mode = 'refuse';
    await signUp('a@example.org');
    await deliver();
    const since = clock.now().toISOString();
    clock.advance(HOUR);
    await signUp('b@example.org');
    await deliver();
    const status = await invoker.run(useCases.getOpsStatus, adminOf(), {});
    const lastError = 'TEM API 403: quotas_exceeded';
    expect(status.mailRefused).toEqual({ count: 2, since, lastError });
    expect(status.mails).toEqual([]);
    expect(status.mailDays.every((d) => d.sent + d.unknown + d.abandoned === 0)).toBe(true);
    expect(status.verdict.state).toBe('ok');
  });
});

describe('PausingMailer', () => {
  const message = { to: { email: 'a@example.org' }, subject: 's' } as MailMessage;

  it('stops asking after a few refusals, longer each time, and starts over after a success', async () => {
    const clock = new FakeClock();
    const provider = new Provider(clock);
    const mailer = new PausingMailer(provider, clock);
    const send = () => mailer.send(message, 'k', TENANT).catch((e: unknown) => e);
    provider.mode = 'refuse';
    for (let i = 0; i < REFUSALS_BEFORE_PAUSE + 5; i++)
      expect(await send()).toBeInstanceOf(MailRefusedError);
    expect(provider.calls).toBe(REFUSALS_BEFORE_PAUSE);

    clock.advance(FIRST_PAUSE_MS);
    await send();
    clock.advance(FIRST_PAUSE_MS);
    await send();
    expect(provider.calls).toBe(REFUSALS_BEFORE_PAUSE + 1);
    clock.advance(FIRST_PAUSE_MS);
    provider.mode = 'ok';
    expect(await send()).toEqual({ providerId: 'p1' });
    expect(await send()).toEqual({ providerId: 'p2' });
  });

  it('lets calls that were under way together start one pause, not a longer one each', async () => {
    const clock = new FakeClock();
    const provider = new Provider(clock);
    const mailer = new PausingMailer(provider, clock);
    const together = () =>
      Promise.all(
        Array.from({ length: 8 }, () => mailer.send(message, 'k', TENANT).catch(() => {}))
      );
    provider.mode = 'refuse';
    await together();
    expect(provider.calls).toBe(8);
    clock.advance(FIRST_PAUSE_MS);
    provider.mode = 'ok';
    expect(await mailer.send(message, 'k', TENANT)).toEqual({ providerId: 'p1' });
  });

  it('does not pause for a failure that says nothing', async () => {
    const clock = new FakeClock();
    const provider = new Provider(clock);
    const mailer = new PausingMailer(provider, clock);
    provider.mode = 'fail';
    for (let i = 0; i < 10; i++) await mailer.send(message, 'k', TENANT).catch(() => {});
    expect(provider.calls).toBe(10);
  });
});

describe('a mailer with an account per site', () => {
  const mail = (stream: MailMessage['stream']): MailMessage => ({
    from: { email: 'news@example.org' },
    to: { email: 'ada@example.org' },
    subject: 'Nieuws',
    text: '',
    html: '',
    stream,
  });

  it('pauses the site whose account is refused, and no other', async () => {
    const asked: string[] = [];
    const mailer = new SitePausingMailer(
      {
        send: async (_message, _key, tenantId) => {
          asked.push(tenantId);
          if (tenantId === 'paused') throw new MailRefusedError('domain paused.example is paused');
          return { providerId: 'p' };
        },
        lookup: async () => null,
      },
      new FakeClock()
    );
    const send = (tenantId: string) => mailer.send(mail('bulk'), 'k', tenantId);
    for (let i = 0; i < REFUSALS_BEFORE_PAUSE + 2; i++)
      await expect(send('paused')).rejects.toThrow('paused.example');
    expect(asked).toHaveLength(REFUSALS_BEFORE_PAUSE);
    expect(await send('other')).toEqual({ providerId: 'p' });
    expect(asked.at(-1)).toBe('other');
  });

  it('sends and looks up each stream at its own provider, for the site it is from', async () => {
    const seen: string[] = [];
    const provider = (name: string): Mailer => ({
      send: async (_message, _key, tenantId) => {
        seen.push(`${name} send ${tenantId}`);
        return { providerId: name };
      },
      lookup: async (_message, _window, tenantId) => {
        seen.push(`${name} lookup ${tenantId}`);
        return null;
      },
    });
    const mailer = new SplitMailer(provider('own'), provider('bulk'));
    const window = { since: new Date(0), until: new Date(1) };
    for (const stream of ['transactional', 'bulk'] as const) {
      await mailer.send(mail(stream), 'k', TENANT);
      await mailer.lookup(mail(stream), window, TENANT);
    }
    expect(seen).toEqual([
      `own send ${TENANT}`,
      `own lookup ${TENANT}`,
      `bulk send ${TENANT}`,
      `bulk lookup ${TENANT}`,
    ]);
  });
});
