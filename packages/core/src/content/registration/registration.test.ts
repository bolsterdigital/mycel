// Registering for an event in memory (ADR 022 rule 3): closing on the site's clock, the refusal at
// `form.submit` whatever an old page showed, one event per form, and what a copy leaves behind.
import { beforeEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { Invoker } from '../../invoke.js';
import { systemPrincipal } from '../../principal.js';
import { FakeClock, MemoryUnitOfWork, TENANT, probeForm } from '../../testing/index.js';
import { buildRegistry, useCases } from '../../use-cases.js';

const FORM = '01900000-0000-7000-8000-00000000f00a';
const SIGNUP = '01900000-0000-7000-8000-00000000f00b';
const admin = systemPrincipal(TENANT, 'test');

type NewDocument = z.input<typeof useCases.createItem.input>['document'];
type Registration =
  | { kind: 'form'; formId: string; closesAt?: string }
  | { kind: 'link'; url: string; closesAt?: string };

const event = (registration?: Registration, blocks: unknown[] = []) =>
  ({
    type: 'page',
    profile: 'event',
    defaultLocale: 'nl',
    locales: ['nl', 'en'],
    title: { nl: 'Buurtavond', en: 'Neighbourhood evening' },
    blocks,
    event: { startsAt: '2026-12-05T20:00', ...(registration ? { registration } : {}) },
  }) as NewDocument;

describe('registering for an event', () => {
  let clock: FakeClock;
  let invoker: Invoker;

  beforeEach(async () => {
    clock = new FakeClock(new Date('2026-12-01T12:00:00Z'));
    const uow = new MemoryUnitOfWork({ clock });
    invoker = new Invoker(buildRegistry(), uow);
    await uow.run(admin, async (ctx) => {
      await ctx.forms.insert({ ...probeForm(FORM), kind: 'contact' });
      await ctx.forms.insert(probeForm(SIGNUP));
    });
  });

  const create = (document: NewDocument, slug = 'buurtavond') =>
    invoker.run(useCases.createItem, admin, { slug, document });
  async function publish(document: NewDocument, slug = 'buurtavond') {
    const { item, revision } = await create(document, slug);
    await invoker.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
    return { item, revision };
  }
  const read = () =>
    invoker.run(useCases.getPublished, admin, { type: 'page', slug: 'buurtavond', locale: 'nl' });
  const submit = (locale = 'nl') =>
    invoker.run(useCases.submitForm, admin, {
      formId: FORM,
      values: { email: 'ada@example.org', consent: true },
      locale,
    });
  const closed = { issues: [{ message: 'event.registration-closed' }] };

  it('puts the form under the content and closes as the event starts, on the site’s clock', async () => {
    await publish(event({ kind: 'form', formId: FORM }));
    const open = await read();
    expect(open.event?.registration).toMatchObject({ kind: 'form', closed: false, closesAt: null });
    expect(open.blocks.map((b) => b.type)).toEqual(['heading', 'signup-form']);
    expect(open.blocks[0]!.id).toBe(open.event!.registration!.blockId);
    expect((await submit()).status).toBe('accepted');

    const zone = open.event!.timeZone;
    // 20:00 on the site's clock is not 20:00 UTC unless that is its zone.
    const offset = zone === 'Europe/Amsterdam' ? 1 : 0;
    clock.current = new Date(Date.UTC(2026, 11, 5, 20 - offset, 0) - 1000);
    expect((await read()).event?.registration?.closed).toBe(false);
    clock.advance(1000);
    expect((await read()).event?.registration?.closed).toBe(true);
    await expect(submit()).rejects.toMatchObject(closed);
    // A visitor in a locale the event does not publish gets the same answer.
    await expect(submit('en')).rejects.toMatchObject(closed);
  });

  it('closes at its own time, and only from what is published', async () => {
    const { item, revision } = await publish(event({ kind: 'form', formId: FORM }));
    const early = event({ kind: 'form', formId: FORM, closesAt: '2026-11-30T12:00' });
    const saved = await invoker.run(useCases.updateItem, admin, {
      itemId: item.id,
      baseRevisionId: revision.id,
      document: early,
    });
    expect((await submit()).status).toBe('accepted');
    await invoker.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: saved.revision!.id,
      locale: 'nl',
    });
    await expect(submit()).rejects.toMatchObject(closed);
  });

  it('adds no second form beside one the editor placed', async () => {
    const block = { id: 'mine', type: 'signup-form', version: 1, props: { formId: FORM } };
    await publish(event({ kind: 'form', formId: FORM }, [block]));
    const page = await read();
    expect(page.blocks.map((b) => b.id)).toEqual(['mine']);
    expect(page.event?.registration?.blockId).toBe('mine');
  });

  it('serves a link while it is open and withholds it after', async () => {
    const url = 'https://tickets.example.org/avond';
    await publish(event({ kind: 'link', url, closesAt: '2026-12-02T09:00' }));
    expect((await read()).event?.registration).toMatchObject({ kind: 'link', url, closed: false });
    expect((await read()).blocks).toEqual([]);
    clock.advance(24 * 60 * 60 * 1000);
    expect((await read()).event?.registration).toMatchObject({ url: null, closed: true });
  });

  it('keeps one form to one event, and a copy leaves registration behind', async () => {
    const { item, revision } = await publish(event({ kind: 'form', formId: FORM }));
    await expect(create(event({ kind: 'form', formId: FORM }), 'tweede')).rejects.toMatchObject({
      issues: [
        { message: 'content.event.registration-form-taken', params: { title: 'Buurtavond' } },
      ],
    });
    const copy = await invoker.run(useCases.duplicateItem, admin, { itemId: item.id });
    expect(copy.revision.document).not.toHaveProperty('event.registration.kind');
    // What is still published holds the form, also once the draft let go of it.
    await invoker.run(useCases.updateItem, admin, {
      itemId: item.id,
      baseRevisionId: revision.id,
      document: event(),
    });
    await expect(create(event({ kind: 'form', formId: FORM }), 'derde')).rejects.toMatchObject({
      issues: [{ message: 'content.event.registration-form-taken' }],
    });
  });

  it('refuses a form that joins a list and one that does not exist', async () => {
    await expect(create(event({ kind: 'form', formId: SIGNUP }))).rejects.toMatchObject({
      issues: [{ message: 'content.event.registration-form-kind' }],
    });
    const missing = '01900000-0000-7000-8000-00000000dead';
    await expect(create(event({ kind: 'form', formId: missing }))).rejects.toMatchObject({
      issues: expect.arrayContaining([
        expect.objectContaining({ message: 'content.event.registration-form-unknown' }),
      ]),
    });
  });
});
