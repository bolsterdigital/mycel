// Provider answers come from files in ../fixtures, the Scaleway TEM v1alpha1 `Email`,
// `CreateEmailResponse` and `ListEmailsResponse` shapes with every field the API documents and
// placeholder values. Rejected: a live recording, which needs the production key and sends a real
// mail; replace a file with a scrubbed recording when one is taken, the tests read only the file.
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MailRefusedError, recordsVerify, renderConfirmationMail } from '@mycel/core';
import { ConsoleMailer, TemMailer, outcomeOf } from './index.js';

const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/${name}.json`, import.meta.url), 'utf8');
const list = JSON.parse(fixture('list'));

const message = {
  ...renderConfirmationMail({
    locale: 'nl',
    tenantName: 'Probe',
    confirmUrl: 'https://x.test/probe/confirm?token=abc',
    from: { email: 'noreply@x.test', name: 'Probe' },
    to: 'ada@example.org',
  }),
  headers: { 'X-Test': '1' },
};

describe('TemMailer', () => {
  it('posts the Scaleway request shape and returns the message id', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const mailer = new TemMailer({
      secretKey: 'scw-secret',
      projectId: 'proj',
      region: 'fr-par',
      fetch: async (url, init) => {
        calls.push({ url: String(url), init: init! });
        return new Response(fixture('send'), { status: 200 });
      },
    });
    expect(await mailer.send(message, 'mailing.confirmation:evt-1')).toEqual({
      providerId: JSON.parse(fixture('send')).emails[0].id,
    });
    expect(calls[0]?.url).toBe(
      'https://api.scaleway.com/transactional-email/v1alpha1/regions/fr-par/emails'
    );
    expect((calls[0]?.init.headers as Record<string, string>)['X-Auth-Token']).toBe('scw-secret');
    const body = JSON.parse(String(calls[0]?.init.body));
    expect(body).toMatchObject({
      from: { email: 'noreply@x.test', name: 'Probe' },
      to: [{ email: 'ada@example.org', name: '' }],
      subject: 'Bevestig je inschrijving bij Probe',
      project_id: 'proj',
      additional_headers: [
        { key: 'X-Test', value: '1' },
        { key: 'X-Mycel-Send-Key', value: 'mailing.confirmation:evt-1' },
      ],
    });
    await mailer.send({ ...message, replyTo: { email: 'ada@example.net' } }, 'evt-2');
    expect(JSON.parse(String(calls[1]?.init.body)).additional_headers).toContainEqual({
      key: 'Reply-To',
      value: 'ada@example.net',
    });
  });

  it('lists by mail_rcpt, subject and window without a status filter, and says null on doubt', async () => {
    const urls: string[] = [];
    let reply: () => Response = () => new Response(fixture('list'), { status: 200 });
    const mailer = new TemMailer({
      secretKey: 's',
      projectId: 'proj',
      region: 'fr-par',
      fetch: async (url) => {
        urls.push(String(url));
        return reply();
      },
    });
    const window = {
      since: new Date('2026-10-21T11:59:00.000Z'),
      until: new Date('2026-10-21T12:01:30.000Z'),
    };
    // A failed send still counts: TEM accepted it (every status, no `statuses` filter).
    expect(await mailer.lookup(message, window)).toEqual({
      providerIds: list.emails.map((e: { id: string }) => e.id),
    });
    const q = new URL(urls[0]!).searchParams;
    expect(Object.fromEntries(q)).toEqual({
      project_id: 'proj',
      mail_rcpt: 'ada@example.org',
      subject: 'Bevestig je inschrijving bij Probe',
      since: '2026-10-21T11:59:00.000Z',
      until: '2026-10-21T12:01:30.000Z',
      page_size: '100',
    });
    expect(q.has('statuses')).toBe(false);
    expect(q.has('mail_to')).toBe(false);

    reply = () => new Response(fixture('list-empty'), { status: 200 });
    expect(await mailer.lookup(message, window)).toEqual({ providerIds: [] });
    // Everything the core cannot count completely is null.
    reply = () => new Response('down', { status: 503 });
    expect(await mailer.lookup(message, window)).toBeNull();
    reply = () => {
      throw new Error('network');
    };
    expect(await mailer.lookup(message, window)).toBeNull();
    reply = () => new Response(JSON.stringify({ emails: [] }), { status: 200 });
    expect(await mailer.lookup(message, window)).toBeNull();
    reply = () => Response.json({ ...list, total_count: 101 });
    expect(await mailer.lookup(message, window)).toBeNull();
    reply = () => new Response('not json', { status: 200 });
    expect(await mailer.lookup(message, window)).toBeNull();
  });

  it('takes a bounce for the address only when the reply is about the address', () => {
    const mail = (flags: string[], message = '5.1.1 mailbox unavailable', status = 'failed') =>
      outcomeOf({ id: 'x', mail_rcpt: 'a@x.test', status, flags, last_tries: [{ message }] });
    expect(mail(['hard_bounce'])).toBe('bounced');
    expect(mail(['mailbox_not_found', 'hard_bounce'])).toBe('bounced');
    expect(mail(['mailbox_not_found'], '5.7.1 rejected')).toBe('bounced');
    // About the sender, the mail or the moment: a blocklisted sender would lose the whole list.
    expect(mail(['hard_bounce'], '550 5.7.1 blocked using a blocklist')).toBeNull();
    expect(mail(['hard_bounce'], '550 5.7.26 DMARC')).toBeNull();
    expect(mail(['hard_bounce', 'mailbox_full'])).toBeNull();
    expect(mail(['hard_bounce', 'blocklisted'])).toBeNull();
    expect(mail(['hard_bounce', 'spam'])).toBeNull();
    expect(mail(['soft_bounce'])).toBeNull();
    // Only a delivered mail can be reported by its reader.
    expect(mail(['spam'], '2.0.0 Ok', 'sent')).toBe('complained');
    expect(mail(['spam'])).toBeNull();
  });

  it('asks for the outcomes one flag at a time, follows the pages and says null on doubt', async () => {
    const [sent, failed] = list.emails;
    const reported = { ...sent, flags: ['spam'] };
    const urls: URL[] = [];
    let broken: Response | null = null;
    const mailer = new TemMailer({
      secretKey: 's',
      projectId: 'proj',
      region: 'fr-par',
      fetch: async (input) => {
        const url = new URL(String(input));
        urls.push(url);
        const { flags, page } = Object.fromEntries(url.searchParams);
        if (broken && flags === 'spam') return broken;
        if (flags === 'spam')
          return Response.json({ total_count: 2, emails: [page === '1' ? reported : failed] });
        return Response.json({ total_count: 1, emails: [failed] });
      },
    });
    const window = {
      since: new Date('2026-10-14T12:00:00.000Z'),
      until: new Date('2026-10-21T12:00:00.000Z'),
    };
    expect(await mailer.outcomes(window)).toEqual([
      {
        providerId: failed.id,
        kind: 'bounced',
        recipient: 'ada@example.org',
        at: new Date(failed.updated_at),
      },
      {
        providerId: sent.id,
        kind: 'complained',
        recipient: 'ada@example.org',
        at: new Date(sent.updated_at),
      },
    ]);
    expect(urls.map((u) => `${u.searchParams.get('flags')} ${u.searchParams.get('page')}`)).toEqual(
      ['mailbox_not_found 1', 'hard_bounce 1', 'spam 1', 'spam 2']
    );
    expect(Object.fromEntries(urls[0]!.searchParams)).toEqual({
      project_id: 'proj',
      flags: 'mailbox_not_found',
      since: '2026-10-14T12:00:00.000Z',
      until: '2026-10-21T12:00:00.000Z',
      page: '1',
      page_size: '100',
    });
    // A part of the answer is no answer.
    for (const reply of [
      new Response('down', { status: 503 }),
      new Response('not json'),
      Response.json({ emails: [] }),
      Response.json({ total_count: 1, emails: [{ id: 'x' }] }),
    ]) {
      broken = reply;
      expect(await mailer.outcomes(window)).toBeNull();
    }
  });

  it('aborts a send that takes longer than the timeout', async () => {
    const mailer = new TemMailer({
      secretKey: 's',
      projectId: 'p',
      region: 'fr-par',
      timeoutMs: 20,
      fetch: (_url, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason))
        ),
    });
    await expect(mailer.send(message, 'k')).rejects.toMatchObject({ name: 'TimeoutError' });
  });

  it.each([
    ['a full quota, whatever its status', 400, fixture('error-quota'), true],
    ['a key without the right', 403, '{"type":"permissions_denied"}', true],
    ['too many requests', 429, '', true],
    ['a malformed address', 400, '{"type":"invalid_arguments"}', false],
    ['an answer that is no JSON', 400, '<html>', false],
    ['a failure that names a quota', 503, fixture('error-quota'), false],
  ])('tells %s apart from an outcome nobody knows', async (_name, status, body, refused) => {
    const mailer = new TemMailer({
      secretKey: 's',
      projectId: 'p',
      region: 'fr-par',
      fetch: async () => new Response(body, { status }),
    });
    const error = await mailer.send(message, 'k').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(error instanceof MailRefusedError).toBe(refused);
  });

  it('throws on an API error with what TEM said', async () => {
    const mailer = new TemMailer({
      secretKey: 's',
      projectId: 'p',
      region: 'fr-par',
      fetch: async () => new Response(fixture('error-quota'), { status: 429 }),
    });
    await expect(mailer.send(message, 'k')).rejects.toThrow(
      `TEM API 429: ${fixture('error-quota').trim()}`
    );
  });
});

describe('ConsoleMailer', () => {
  it('prints the text part and spools the message as JSON when asked', async () => {
    const lines: string[] = [];
    const dir = mkdtempSync(join(tmpdir(), 'mycel-spool-'));
    const mailer = new ConsoleMailer((l) => lines.push(l), dir);
    await mailer.send(message, 'k1');
    expect(lines[0]).toContain('To: ada@example.org');
    expect(lines[0]).toContain('https://x.test/probe/confirm?token=abc');
    const files = readdirSync(dir);
    expect(files).toHaveLength(1);
    const spooled = JSON.parse(readFileSync(join(dir, files[0]!), 'utf8'));
    expect(spooled).toMatchObject({ key: 'k1', to: { email: 'ada@example.org' } });
    expect(spooled.text).toContain('https://x.test/probe/confirm?token=abc');
    const window = { since: new Date(Date.now() - 60_000), until: new Date(Date.now() + 60_000) };
    expect(await mailer.lookup(message, window)).toEqual({ providerIds: ['console-1'] });
    expect(await mailer.lookup({ ...message, to: { email: 'bob@example.org' } }, window)).toEqual({
      providerIds: [],
    });
    rmSync(dir, { recursive: true });
  });

  it('lets an address bounce or complain by its name', async () => {
    const mailer = new ConsoleMailer(() => {});
    const window = { since: new Date(Date.now() - 1000), until: new Date(Date.now() + 1000) };
    for (const email of ['bounce+a@example.org', 'complaint+a@example.org', 'a@example.org'])
      await mailer.send({ ...message, to: { email } }, email);
    expect(await mailer.outcomes(window)).toMatchObject([
      { kind: 'bounced', recipient: 'bounce+a@example.org' },
      { kind: 'complained', recipient: 'complaint+a@example.org' },
    ]);
  });

  it('pretends to manage sending domains, the same in every process, by the name of the domain', async () => {
    const web = new ConsoleMailer(() => {});
    const worker = new ConsoleMailer(() => {});
    const added = await web.register('post.example.org');
    expect(added.records.map((r) => [r.purpose, r.name, r.found])).toEqual([
      ['dkim', 'mycel1._domainkey.post.example.org', false],
      ['dkim', 'mycel2._domainkey.post.example.org', false],
      ['return_path', 'bounces.post.example.org', false],
      ['dmarc', '_dmarc.post.example.org', false],
    ]);
    expect(recordsVerify(added)).toBe(false);
    // The worker never saw the registration and still answers for it.
    expect(recordsVerify((await worker.check(added.ref))!)).toBe(true);

    const pending = await worker.check((await web.register('pending.example.org')).ref);
    expect(pending!.records.every((r) => !r.found)).toBe(true);
    const nodmarc = (await worker.check((await web.register('nodmarc.example.org')).ref))!;
    expect(nodmarc.usable).toBe(true);
    expect(recordsVerify(nodmarc)).toBe(false);
    expect(await worker.check('someone-elses-ref')).toBeNull();
  });
});
