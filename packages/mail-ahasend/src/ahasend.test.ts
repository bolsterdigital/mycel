// The AhaSend adapter against answers of its API. Domains, the sub-account and the refusals were
// recorded on 2027-01-01 (names and ids replaced); messages and suppressions follow its published
// schema, because nothing could be sent before a domain verified.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  MailRefusedError,
  recordsVerify,
  SendingDomainUnavailableError,
  type MailMessage,
  type SiteMailAccount,
} from '@mycel/core';
import { accountName, AhaSendMailer, MARKETING_DAILY_MAX, toProviderDomain } from './index.js';

const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8'));
const errors = fixture('errors') as Record<string, { status: number; body: string }>;
const failure = (name: string) => new Response(errors[name]!.body, errors[name]);

const PARENT = { accountId: 'parent', apiKey: 'parent-key' };
const SITE = 'tenant-a';
const DOMAIN = 'post.example.org';
const ACCOUNT: SiteMailAccount = { accountId: 'child', secret: 'child-key' };
const WINDOW = {
  since: new Date('2026-12-25T00:00:00.000Z'),
  until: new Date('2027-01-01T00:00:00.000Z'),
};
const message: MailMessage = {
  from: { email: `news@${DOMAIN}`, name: 'Probe' },
  to: { email: 'ada@example.org' },
  subject: 'Het nieuws',
  text: 'Hallo',
  html: '<p>Hallo</p>',
  headers: {
    'List-Unsubscribe': '<https://example.org/u?token=t>',
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  },
  stream: 'bulk',
};

interface Call {
  what: string;
  key: string;
  body: unknown;
  query: Record<string, string>;
  headers: Headers;
}

/** A mailer whose API is `answer`; keeps every call and the stored accounts. */
function setup(answer: (what: string, call: Call) => unknown, account: SiteMailAccount | null) {
  const calls: Call[] = [];
  const reports: string[] = [];
  const stored = new Map(account ? [[SITE, account]] : []);
  const mailer = new AhaSendMailer({
    parent: PARENT,
    accounts: {
      get: async (tenantId) => stored.get(tenantId) ?? null,
      save: async (tenantId, made) => void stored.set(tenantId, made),
    },
    report: (line) => reports.push(line),
    fetch: async (input, init) => {
      const url = new URL(String(input));
      const headers = new Headers(init?.headers);
      const call: Call = {
        what: `${init?.method ?? 'GET'} ${url.pathname.replace('/v2/accounts/', '')}`,
        key: headers.get('authorization')?.replace('Bearer ', '') ?? '',
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
        query: Object.fromEntries(url.searchParams),
        headers,
      };
      calls.push(call);
      const said = answer(call.what, call);
      return said instanceof Response ? said : Response.json(said);
    },
  });
  return { mailer, calls, stored, reports, domains: mailer.domainsOf(SITE) };
}

describe('a sending domain at AhaSend', () => {
  const subAccount = fixture('sub-account');
  const opening = (existing: unknown[]) => (what: string) => {
    if (what === 'GET parent/sub-accounts')
      return { data: existing, pagination: { has_more: false } };
    if (what === 'POST parent/sub-accounts') return subAccount;
    if (what.endsWith('/api-keys')) return { secret_key: 'made-key' };
    if (what.startsWith('DELETE')) return failure('missing');
    return fixture('domain');
  };

  it('opens an account for the site once, and registers a marketing domain with its key', async () => {
    const { domains, calls, stored } = setup(opening([]), null);
    const made = await domains.register(DOMAIN);
    expect(calls.map((c) => [c.what, c.key])).toEqual([
      ['GET parent/sub-accounts', 'parent-key'],
      ['POST parent/sub-accounts', 'parent-key'],
      [`POST parent/sub-accounts/${subAccount.id}/api-keys`, 'parent-key'],
      [`DELETE ${subAccount.id}/domains/${DOMAIN}`, 'made-key'],
      [`POST ${subAccount.id}/domains`, 'made-key'],
    ]);
    expect(calls[1]!.body).toEqual({ name: accountName(SITE), website: DOMAIN });
    expect(calls[4]!.body).toEqual({ domain: DOMAIN, sending_type: 'marketing' });
    expect(stored.get(SITE)).toEqual({ accountId: subAccount.id, secret: 'made-key' });
    expect(made.usable).toBe(false);

    calls.length = 0;
    await domains.register(DOMAIN);
    expect(calls.every((c) => c.key === 'made-key')).toBe(true);
  });

  it('uses the account a run that died left behind, and opens none when it cannot look', async () => {
    const left = setup(opening([{ id: 'left', name: accountName(SITE) }]), null);
    await left.domains.register(DOMAIN);
    expect(left.calls.map((c) => c.what)).not.toContain('POST parent/sub-accounts');
    expect(left.stored.get(SITE)?.accountId).toBe('left');

    const blind = setup(() => failure('key'), null);
    await expect(blind.domains.register(DOMAIN)).rejects.toThrow(SendingDomainUnavailableError);
    expect(blind.calls).toHaveLength(1);
    expect(blind.reports).toHaveLength(1);
  });

  it('asks for the records Mycel needs and leaves out those of features it does not use', () => {
    const { records } = toProviderDomain(fixture('domain'));
    expect(records.map((r) => [r.purpose, r.type, r.name, r.required])).toEqual([
      ['dkim', 'CNAME', `ahasend._domainkey.${DOMAIN}`, true],
      ['dkim', 'CNAME', `ahasend2._domainkey.${DOMAIN}`, false],
      ['spf', 'TXT', DOMAIN, true],
      ['dmarc', 'TXT', `_dmarc.${DOMAIN}`, true],
      ['return_path', 'CNAME', `aharp.${DOMAIN}`, false],
    ]);
  });

  it('verifies on what AhaSend found, and not while it paused the domain', () => {
    const found = (over: object, propagated = true) => {
      const d = fixture('domain');
      return toProviderDomain({
        ...d,
        dns_valid: true,
        dns_records: d.dns_records.map((r: object) => ({ ...r, propagated })),
        ...over,
      });
    };
    expect(recordsVerify(found({}))).toBe(true);
    expect(recordsVerify(found({ paused: true }))).toBe(false);
    // Whatever AhaSend thinks of it, a missing DMARC record holds the domain back.
    expect(recordsVerify(found({}, false))).toBe(false);
  });

  it('gives a domain added again other records, and never answers for the one before', async () => {
    const [first, again] = [fixture('domain'), fixture('domain-again')];
    const dkim = (d: unknown) => toProviderDomain(d as never).records[0]!;
    expect(dkim(first).name).toBe(dkim(again).name);
    expect(dkim(first).value).not.toBe(dkim(again).value);

    const { domains, calls } = setup(() => again, ACCOUNT);
    expect(await domains.check(toProviderDomain(first).ref)).toBeNull();
    expect((await domains.check(toProviderDomain(again).ref))?.ref).toBe(`${again.id}/${DOMAIN}`);
    expect(calls[0]!.what).toBe(`POST child/domains/${DOMAIN}/check-dns`);
  });

  it('tells "gone" from "no answer", and removes what is gone without complaint', async () => {
    const ref = `id/${DOMAIN}`;
    const gone = setup(() => failure('missing'), ACCOUNT);
    expect(await gone.domains.check(ref)).toBeNull();
    await gone.domains.remove(ref);
    const silent = setup(() => new Response('', { status: 503 }), ACCOUNT);
    await expect(silent.domains.check(ref)).rejects.toThrow(SendingDomainUnavailableError);
    await expect(silent.domains.remove(ref)).rejects.toThrow(SendingDomainUnavailableError);
  });
});

describe('newsletters through AhaSend', () => {
  it("sends from the site's account, with Mycel's own unsubscribe headers and no tracking", async () => {
    const { mailer, calls } = setup(() => fixture('send'), ACCOUNT);
    expect(await mailer.send(message, 'mailing.edition:s:e', SITE)).toEqual({
      providerId: '0199f1c2-7d3a-7b4e-9a1f-2c3d4e5f6a7b',
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ what: 'POST child/messages', key: 'child-key' });
    expect(calls[0]!.body).toEqual({
      from: message.from,
      recipients: [{ email: 'ada@example.org' }],
      subject: 'Het nieuws',
      text_content: 'Hallo',
      html_content: '<p>Hallo</p>',
      headers: message.headers,
      tracking: { open: false, click: false },
      retention: { metadata: 30, data: 0 },
    });
    // A refused send would stay refused under the same key for a day (ahasend.ts).
    expect(calls[0]!.headers.has('idempotency-key')).toBe(false);
    // AhaSend refuses a Reply-To among the headers beside its own field.
    await mailer.send({ ...message, replyTo: { email: 'ada@example.net' } }, 'k', SITE);
    expect(calls[1]!.body).toMatchObject({
      reply_to: { email: 'ada@example.net' },
      headers: message.headers,
    });
  });

  it('tells a refusal that waiting mends from one about the mail, and from no answer', async () => {
    const send = (answer: () => unknown, account: SiteMailAccount | null = ACCOUNT) =>
      setup(answer, account)
        .mailer.send(message, 'k', SITE)
        .then(
          () => 'sent',
          (e: Error) => e.name
        );
    expect(await send(() => failure('dns'))).toBe('MailRefusedError');
    expect(await send(() => failure('key'))).toBe('MailRefusedError');
    expect(await send(() => new Response('{}', { status: 429 }))).toBe('MailRefusedError');
    expect(await send(() => fixture('send'), null)).toBe(new MailRefusedError('').name);
    expect(await send(() => failure('address'))).toBe('AhaSendError');
    expect(await send(() => new Response('', { status: 503 }))).toBe('AhaSendError');
    expect(await send(() => ({ data: [{ id: null, status: 'error', error: 'no' }] }))).toBe(
      'Error'
    );
  });

  it('looks an attempt up by recipient, subject and time, over every page', async () => {
    const pages = fixture('sent-to-dora').data;
    const { mailer, calls } = setup(
      (_what, { query }) =>
        query['after']
          ? { data: [pages[1]], pagination: { has_more: false } }
          : { data: [pages[0]], pagination: { has_more: true, next_cursor: 'next' } },
      ACCOUNT
    );
    expect(await mailer.lookup(message, WINDOW, SITE)).toEqual({
      providerIds: ['m-dora-1', 'm-dora-2'],
    });
    expect(calls[0]!.query).toEqual({
      recipient: 'ada@example.org',
      subject: 'Het nieuws',
      from_time: WINDOW.since.toISOString(),
      to_time: WINDOW.until.toISOString(),
      limit: '100',
    });
    expect(calls[1]!.query['after']).toBe('next');
    for (const reply of [{}, { data: [{}] }, { data: [] }, new Response('', { status: 500 })])
      expect(await setup(() => reply, ACCOUNT).mailer.lookup(message, WINDOW, SITE)).toBeNull();
  });

  it('reads dead addresses, and a complaint as one about the last mail before it', async () => {
    const answer = (what: string, { query }: Call) => {
      if (what.endsWith('/suppressions')) return fixture('suppressions');
      if (query['status'] === 'Bounced') return fixture('bounced');
      return query['recipient'] === 'dora@example.org'
        ? fixture('sent-to-dora')
        : { data: [], pagination: { has_more: false } };
    };
    const { mailer, calls } = setup(answer, ACCOUNT);
    expect(await mailer.outcomesOf(SITE, WINDOW)).toEqual([
      // Not the policy refusal nor the bounce nobody classified: those are about the sender.
      {
        providerId: 'm-dead',
        kind: 'bounced',
        recipient: 'ada@example.org',
        at: new Date('2026-12-30T09:00:30Z'),
      },
      {
        providerId: 'm-dora-2',
        kind: 'complained',
        recipient: 'dora@example.org',
        at: new Date('2026-12-30T10:00:00Z'),
      },
    ]);
    const asked = calls.find((c) => c.query['recipient'] === 'dora@example.org')!;
    expect(asked.query['to_time']).toBe('2026-12-30T10:00:00.000Z');

    expect(await mailer.outcomesOf('another-site', WINDOW)).toEqual([]);
    const silent = (part: string) => (what: string, call: Call) =>
      what.endsWith(part) && call.query['status'] !== 'Bounced'
        ? new Response('', { status: 500 })
        : answer(what, call);
    for (const part of ['/suppressions', '/messages'])
      expect(await setup(silent(part), ACCOUNT).mailer.outcomesOf(SITE, WINDOW)).toBeNull();
  });

  it('starts below the limit AhaSend sets for a new account', () => {
    expect(MARKETING_DAILY_MAX).toBe(100);
  });
});
