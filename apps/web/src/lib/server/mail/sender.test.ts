// Where the installation sends no newsletters (`MAIL_SENDING_DOMAIN=none`) every screen that mails
// a list says so, in the reader's language and before anything else is asked of them, and the test
// to oneself stays. The real registry on the in-memory store answers, so what a screen says here is
// what core refuses with.
// Rejected: a second server in the browser suite for one setting; the suite runs on an installation
// that sends, and what differs is what these modules hand the screens.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { Invoker, SupporterEvent, buildRegistry, ingest, useCases } from '@mycel/core';
import { MemoryUnitOfWork, adminOf, principal, probeForm } from '@mycel/core/testing';
import EmailPanel from '../../admin/email-preview/EmailPanel.svelte';
import NotSending from '../../admin/email-preview/NotSending.svelte';
import { overviewOf } from './edition-overview.js';
import { followPanel } from './follow.js';
import { newsletterPanel } from './newsletter.js';
import { sendingBlocked, typedLocalPart } from './sender.js';
import { welcomeDetail } from './welcome.js';

const state = vi.hoisted(() => ({ runtime: {} as object }));
vi.mock('../runtime.js', () => ({ runtime: () => state.runtime }));

const admin = adminOf();
const tenant = { slug: 'probe', name: 'Probe', defaultLocale: 'nl' };
const LIST = 'news';
const FORM = '01900000-0000-7000-8000-00000000f000';
const SAYS = {
  nl: 'Deze site kan nog geen nieuwsbrieven versturen.',
  en: 'This site cannot send newsletters yet.',
};

let uow: MemoryUnitOfWork;
let invoker: Invoker;

const article = async ({ published = false, edition = false }) => {
  const { item, revision } = await invoker.run(useCases.createItem, admin, {
    document: {
      type: 'article',
      ...(edition ? { profile: 'edition' as const } : {}),
      defaultLocale: 'nl',
      locales: ['nl'],
      title: { nl: 'Het nieuws' },
      lead: { nl: 'Dit is er gebeurd.' },
      blocks: [],
      delivery: { web: true, email: { listId: LIST, subject: { nl: 'Het nieuws' } } },
    },
  });
  if (published)
    await invoker.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
  return item.id;
};

const panelOf = async (itemId: string, ui = 'nl') =>
  (await newsletterPanel(admin, tenant, itemId, { ui, work: 'nl', zone: 'Europe/Amsterdam' }))!;
const shown = async (itemId: string, locale: 'nl' | 'en') =>
  render(EmailPanel, {
    props: {
      panel: await panelOf(itemId, locale),
      work: 'nl',
      outcome: null,
      locale,
      values: {},
      canWrite: false,
    },
  }).body;

beforeEach(async () => {
  uow = new MemoryUnitOfWork();
  invoker = new Invoker(buildRegistry(), uow);
  state.runtime = {
    invoker,
    uow,
    siteUrl: (_site: unknown, path: string) => `https://probe.example.org${path}`,
    mailFrom: { email: 'news@host.example' },
  };
  await uow.run(admin, async (ctx) => {
    await ctx.forms.insert({ ...probeForm(FORM), list: LIST });
    await ingest(
      ctx,
      SupporterEvent.parse({
        schema: 'wings.supporter-event.v1',
        id: 'signup-1',
        type: 'newsletter.subscribed',
        email: 'ada@example.org',
        occurred_at: ctx.clock.now().toISOString(),
        source: 'test',
        source_site: 'urn:test',
        source_ref: 'test:1',
        props: { list: LIST, confirmed: true, locale: 'nl' },
      })
    );
  });
});

describe('an installation that sends no newsletters', () => {
  beforeEach(() => {
    uow.bulkMail.sendsFrom = 'none';
  });

  it.each(['nl', 'en'] as const)('says so on an article and keeps the test (%s)', async (ui) => {
    const itemId = await article({ published: true });
    const body = await shown(itemId, ui);
    expect(body).toContain(SAYS[ui]);
    expect(body).toContain('?/test&amp;locale=nl');
    expect(body).not.toContain('/email/send?locale=');
    uow.bulkMail.sendsFrom = 'installation';
    const sends = await shown(itemId, ui);
    expect(sends).not.toContain(SAYS[ui]);
    expect(sends).toContain('/email/send?locale=');
  });

  it('gives that reason before what the article still needs, without a test to send', async () => {
    const panel = await panelOf(await article({}));
    expect(panel.blocked).toBe('admin.email.refused.notOffered');
    expect(panel.send).toEqual({ ok: false, reason: 'not-offered', testable: false });
  });

  it('never calls an edition ready, and still counts who it is for', async () => {
    const itemId = await article({ edition: true });
    const read = () => overviewOf(admin, tenant, itemId, 'nl', 'nl');
    const off = { siteRefusal: 'not-offered', sender: null, ready: false, recipients: 1 };
    expect(await read()).toMatchObject(off);
    uow.bulkMail.sendsFrom = 'installation';
    const on = { siteRefusal: null, sender: 'news@host.example', ready: true, recipients: 1 };
    expect(await read()).toMatchObject(on);
    const named = { from: 'Probe <news@host.example>', replyTo: null };
    expect(await read()).toMatchObject(named);
    await invoker.run(useCases.updateMailSender, admin, {
      baseVersion: 0,
      sender: { name: 'Ada', localPart: 'ada', replyTo: 'ada@example.org' },
    });
    // The part before the @ waits for a domain of the site's own.
    const chosen = { from: 'Ada <news@host.example>', replyTo: 'ada@example.org' };
    expect(await read()).toMatchObject(chosen);
  });

  it('says so above the followers of a section and above a welcome series', async () => {
    const section = await invoker.run(useCases.createSection, admin, {
      slug: 'nieuws',
      title: { nl: 'Nieuws' },
    });
    const blocked = async () => [
      (await followPanel(admin, tenant, { kind: 'section', ...section }, 'nl'))?.blocked,
      (await welcomeDetail(admin, LIST, { ui: 'nl', site: 'nl' })).blocked,
    ];
    expect(await blocked()).toEqual([
      'admin.email.refused.notOffered',
      'admin.email.refused.notOffered',
    ]);
    uow.bulkMail.sendsFrom = 'site';
    expect(await blocked()).toEqual([
      'admin.email.refused.noSendingDomain',
      'admin.email.refused.noSendingDomain',
    ]);
    uow.bulkMail.sendsFrom = 'installation';
    expect(await blocked()).toEqual([null, null]);
  });

  it('asks nothing for a principal who may not read it', async () => {
    expect(await sendingBlocked(principal({ capabilities: ['mailing:send'] }))).toBeNull();
  });
});

describe('the note', () => {
  it.each(['nl', 'en'] as const)('names the reason and what waits (%s)', (locale) => {
    const why = 'admin.email.refused.notOffered';
    const note = render(NotSending, {
      props: { why, means: 'admin.welcome.notSending', locale },
    }).body;
    expect(note).toContain(SAYS[locale]);
    expect(note.match(/<p>/g)).toHaveLength(2);
    // It stands there from the start: nothing for a screen reader to announce.
    expect(note).not.toContain('role=');
    expect(render(NotSending, { props: { why: null, locale } }).body).not.toContain('<p>');
  });
});

it('reads the part before the @ from a whole address of the site, and leaves another to core', () => {
  expect(typedLocalPart('Ada@Post.example.org', 'post.example.org')).toBe('Ada');
  expect(typedLocalPart('ada', 'post.example.org')).toBe('ada');
  expect(typedLocalPart('ada@elsewhere.example', 'post.example.org')).toBe('ada@elsewhere.example');
  expect(typedLocalPart('', 'post.example.org')).toBeNull();
});
