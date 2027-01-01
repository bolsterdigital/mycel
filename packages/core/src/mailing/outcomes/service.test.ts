// What a bounce or a complaint changes (ADR 010 rule 8), in memory: who a newsletter then skips,
// what the supporter's log and page say, and what starts the mail again. What the provider's flags
// mean is in packages/mail-tem/src/tem.test.ts; two workers and two sites over Postgres are in
// packages/db/src/mail-editions.test.ts.

import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_ACCESS } from '../../entitlements/model.js';
import { Invoker } from '../../invoke.js';
import type { UnitOfWork } from '../../ports.js';
import { systemPrincipal } from '../../principal.js';
import { SupporterEvent, type SupporterEventType } from '../../supporters/events.js';
import { rebuildProjection } from '../../supporters/model.js';
import { ingest } from '../../supporters/service.js';
import {
  FakeClock,
  MemoryMailer,
  MemoryTenants,
  MemoryUnitOfWork,
  pageDocument,
  probeTenant,
  TENANT,
} from '../../testing/index.js';
import { buildRegistry, useCases } from '../../use-cases.js';
import { EDITION_SUBSCRIBER, deliverEdition, editionMailSource } from '../edition-delivery.js';
import { EDITION_SENT } from '../edition.js';
import type { MailOutcomeKind } from '../ports.js';
import { recipientIntentKey } from '../send-attempts.js';
import { readMailOutcomes } from './service.js';

const SITE = { name: 'Probe', url: 'http://localhost:5173/probe', defaultLocale: 'nl' };
const LIST = 'newsletter';
const ADA = 'ada@example.org';
const BOB = 'bob@example.org';

describe('mail outcomes', () => {
  const admin = systemPrincipal(TENANT, 'test');
  let clock: FakeClock;
  let uow: MemoryUnitOfWork;
  let invoker: Invoker;
  let mailer: MemoryMailer;
  let n = 0;

  const event = (type: SupporterEventType, email: string, props: Record<string, unknown> = {}) =>
    uow.run(admin, (ctx) =>
      ingest(
        ctx,
        SupporterEvent.parse({
          schema: 'wings.supporter-event.v1',
          id: `event-${++n}`,
          type,
          email,
          occurred_at: clock.now().toISOString(),
          source: 'test',
          source_site: 'urn:test',
          source_ref: `test:${n}`,
          props: { list: LIST, confirmed: true, locale: 'nl', ...props },
        })
      )
    );
  const projection = (email: string) =>
    uow.run(admin, (ctx) => ctx.supporters.getProjection(email));
  const deps = () => ({
    mailer,
    signer: uow.signer,
    clock,
    tenants: new MemoryTenants([probeTenant(TENANT)]),
    uow,
    from: { email: 'noreply@example.org' },
    platform: uow.platform,
    access: async () => DEFAULT_ACCESS,
  });
  /** Write and send one newsletter; returns what the send answered. */
  const newsletter = async (slug: string) => {
    const { item, revision } = await invoker.run(useCases.createItem, admin, {
      slug,
      document: {
        ...pageDocument({ title: { nl: slug, en: slug } }),
        type: 'article' as const,
        delivery: { email: { listId: LIST, subject: { nl: slug } } },
      },
    });
    await invoker.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
    const preview = await invoker.run(useCases.getEdition, admin, {
      itemId: item.id,
      locale: 'nl',
      site: SITE,
    });
    const sent = await invoker.run(useCases.sendEdition, admin, {
      itemId: item.id,
      locales: ['nl'],
      site: SITE,
    });
    expect({ recipients: preview.recipients, skipped: preview.skipped }).toEqual({
      recipients: sent.recipients,
      skipped: sent.skipped,
    });
    await deliverEdition(deps(), TENANT, sent.editionId);
    return { ...sent, itemId: item.id };
  };
  const providerIdOf = (email: string) =>
    uow.run(admin, async (ctx) => {
      const { id } = (await ctx.supporters.getProjection(email))!;
      const row = [...uow.store.for(TENANT).mailSends.values()].find((m) => m.key.includes(id));
      return row!.providerId!;
    });
  const report = async (kind: MailOutcomeKind, email: string, providerId?: string) => {
    mailer.reported.push({
      providerId: providerId ?? (await providerIdOf(email)),
      kind,
      recipient: email.toUpperCase(),
      at: clock.now(),
    });
  };
  const read = () =>
    readMailOutcomes({ feedback: mailer, uow, clock, tenantIds: async () => [TENANT] });
  const recipients = (from: number) => mailer.sent.slice(from).map((m) => m.to.email);

  beforeEach(async () => {
    clock = new FakeClock();
    uow = new MemoryUnitOfWork({ clock });
    invoker = new Invoker(buildRegistry(), uow);
    mailer = new MemoryMailer();
    await event('newsletter.subscribed', ADA);
    await event('newsletter.subscribed', BOB);
    clock.advance(60_000);
    await newsletter('first');
    clock.advance(60_000);
  });

  it.each(['bounced', 'complained'] as const)(
    'skips who %s in the next newsletter, says so, and leaves the consent',
    async (kind) => {
      await report(kind, ADA);
      expect(await read()).toBe(1);
      const before = mailer.sent.length;
      expect(await newsletter('second')).toMatchObject({ recipients: 1, skipped: 1 });
      expect(recipients(before)).toEqual([BOB]);
      expect(await projection(ADA)).toMatchObject({
        lists: [LIST],
        mailBlock: { reason: kind, since: clock.now().toISOString() },
      });
      const { id } = (await projection(ADA))!;
      const page = await invoker.run(useCases.getSupporterTimeline, admin, { supporterId: id });
      expect(page.supporter.mailBlock?.reason).toBe(kind);
      expect(page.events.map((e) => e.type)).toContain(`email.${kind}`);
    }
  );

  it('records an outcome once, however often the provider lists it', async () => {
    await report('bounced', ADA);
    expect([await read(), await read()]).toEqual([1, 0]);
    await report('complained', ADA);
    expect(await read()).toBe(0);
    expect((await projection(ADA))?.mailBlock?.reason).toBe('bounced');
  });

  it('changes nobody for a mail this site did not send or an address nobody holds', async () => {
    await report('bounced', ADA, 'of-another-site');
    expect(await read()).toBe(0);
    expect((await projection(ADA))?.mailBlock).toBeNull();
    const old = await providerIdOf(ADA);
    await event('supporter.email_changed', ADA, { new_email: 'ada@new.example.org' });
    await report('bounced', ADA, old);
    expect(await read()).toBe(1);
    expect((await projection('ada@new.example.org'))?.mailBlock).toBeNull();
  });

  it('starts again after a new confirmation, and after a new address only for a bounce', async () => {
    await report('bounced', ADA);
    await report('complained', BOB);
    await read();
    clock.advance(1000);
    await event('supporter.email_changed', ADA, { new_email: 'ada@new.example.org' });
    await event('supporter.email_changed', BOB, { new_email: 'bob@new.example.org' });
    expect((await projection('ada@new.example.org'))?.mailBlock).toBeNull();
    expect((await projection('bob@new.example.org'))?.mailBlock?.reason).toBe('complained');
    // Signing up is not enough: the link in the mail is.
    await event('newsletter.subscribed', 'bob@new.example.org', { confirmed: false });
    expect((await projection('bob@new.example.org'))?.mailBlock).not.toBeNull();
    await event('consent.given', 'bob@new.example.org');
    expect((await projection('bob@new.example.org'))?.mailBlock).toBeNull();
    expect(await newsletter('third')).toMatchObject({ recipients: 2, skipped: 0 });
  });

  it('refuses the block from an envelope, and a rebuild without the props of an erased log', async () => {
    expect(await event('email.bounced', ADA, { subscriber: 'mailing.edition' })).toBe(false);
    expect((await projection(ADA))?.mailBlock).toBeNull();
    await report('bounced', ADA);
    await read();
    const log = [...uow.store.for(TENANT).events.values()].filter((e) => e.email === ADA);
    expect(rebuildProjection(log)?.mailBlock?.reason).toBe('bounced');
    expect(rebuildProjection(log.map((e) => ({ ...e, props: {} })))?.mailBlock).toBeNull();
  });

  it('does not call a bounce an activity of the person', async () => {
    const before = (await projection(ADA))!.lastActivity;
    await report('bounced', ADA);
    await read();
    expect((await projection(ADA))!.lastActivity).toBe(before);
  });

  it('gives a recipient blocked after the send no mail from the reconcile job either', async () => {
    const { id } = (await projection(ADA))!;
    const { editionId } = await newsletter('fourth');
    const rebuilt = () =>
      editionMailSource(deps())(
        {
          id: editionId,
          type: EDITION_SENT,
          tenantId: TENANT,
          occurredAt: clock.now(),
          actor: admin.actor,
          props: {},
        },
        recipientIntentKey(EDITION_SUBSCRIBER, id, editionId)
      );
    expect(await rebuilt()).not.toBeNull();
    await report('bounced', ADA);
    await read();
    expect(await rebuilt()).toBeNull();
  });

  it('fails when the provider cannot say, and visits every site when one of them fails', async () => {
    mailer.outcomes = async () => null;
    await expect(read()).rejects.toThrow(/did not say/);
    mailer = new MemoryMailer();
    await report('bounced', ADA);
    const partly: UnitOfWork = {
      run: async (as, fn) => {
        if (as.tenantId !== TENANT) throw new Error('down');
        return uow.run(as, fn);
      },
    };
    const visit = readMailOutcomes({
      feedback: mailer,
      uow: partly,
      clock,
      tenantIds: async () => ['another', TENANT],
    });
    await expect(visit).rejects.toThrow('1 tenant');
    expect((await projection(ADA))?.mailBlock?.reason).toBe('bounced');
  });

  it("reads each site's own account, and one that is silent hides nothing of another", async () => {
    const asked: string[] = [];
    const providerId = await providerIdOf(ADA);
    const visit = (shared: boolean) =>
      readMailOutcomes({
        feedback: { outcomes: async () => (shared ? [] : null) },
        siteFeedback: {
          outcomesOf: async (tenantId) => {
            asked.push(tenantId);
            if (tenantId !== TENANT) return null;
            return [{ providerId, kind: 'bounced', recipient: ADA, at: clock.now() }];
          },
        },
        uow,
        clock,
        tenantIds: async () => ['another', TENANT],
      });
    await expect(visit(true)).rejects.toThrow('1 tenant');
    expect(asked).toEqual(['another', TENANT]);
    expect((await projection(ADA))?.mailBlock?.reason).toBe('bounced');
    // The provider of the other mail says nothing: the accounts are read all the same.
    await expect(visit(false)).rejects.toThrow();
    expect(asked).toHaveLength(4);
  });
});
