// The announcement bar over the memory adapter (ADR 045), through the registry, so the words, the
// choice between bars, the ends, the rights and the trash are tested where every front calls them.
// `packages/db/src/announcements/` holds Postgres to the same answers and to the race between
// switching a bar on and deleting its target.

import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { Invoker } from '../invoke.js';
import { anonymousPrincipal, type Principal } from '../principal.js';
import { expectCode, FakeClock, MemoryUnitOfWork, principal, TENANT } from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { exampleId } from '../util/ids.js';
import type { Announcement } from './model.js';

const START = '2027-01-01T12:00:00.000Z';
const TWO = { locales: ['nl', 'en'] };

type NewBar = z.input<typeof useCases.createAnnouncement.input>;

function setup() {
  const clock = new FakeClock(new Date(START));
  const invoker = new Invoker(buildRegistry(), new MemoryUnitOfWork({ clock }));
  const editor = principal({
    capabilities: ['content:read', 'content:write', 'content:publish', 'forms:write'],
  });
  const writer = principal({ capabilities: ['content:read', 'content:write'] });
  const visitor = anonymousPrincipal(TENANT, ['content:read']);
  const at = (moment: string) => void (clock.current = new Date(moment));

  async function publish(itemId: string, locales: string[]) {
    const { item } = await invoker.run(useCases.getItem, editor, { itemId });
    for (const locale of locales)
      await invoker.run(useCases.publishItem, editor, {
        itemId,
        revisionId: item.latestRevisionId,
        locale,
      });
  }
  async function item(
    slug: string,
    document: { [key: string]: unknown } = {},
    live = (document.locales as string[]) ?? ['nl']
  ) {
    const created = await invoker.run(useCases.createItem, editor, {
      slug,
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: slug },
        blocks: [],
        ...document,
      } as never,
    });
    await publish(created.item.id, live);
    return created.item.id;
  }
  const event = (slug: string, startsAt: string, more = {}) =>
    item(slug, { profile: 'event', event: { startsAt }, ...more });
  async function change(itemId: string, more: { [key: string]: unknown }) {
    const { revision } = await invoker.run(useCases.getItem, editor, { itemId });
    await invoker.run(useCases.updateItem, editor, {
      itemId,
      baseRevisionId: revision.id,
      document: { ...revision.document, ...more } as never,
    });
  }

  /** A campaign with a published landing page, open unless said otherwise. */
  async function campaign(
    slug: string,
    { closesAt = null as string | null, open = true, kind = 'petition' as const } = {}
  ) {
    const made = await invoker.run(useCases.composeCampaign, editor, {
      kind,
      title: { nl: 'Red het park', en: 'Save the park' },
      defaultLocale: 'nl',
      ...TWO,
      slug,
    });
    await publish(made.landingItemId, TWO.locales);
    const of = async () => {
      const { id, updatedAt } = await invoker.run(useCases.getCampaign, editor, {
        campaignId: made.id,
      });
      return { campaignId: id, baseUpdatedAt: updatedAt };
    };
    if (closesAt)
      await invoker.run(useCases.updateCampaign, editor, {
        ...(await of()),
        window: { opensAt: null, closesAt },
      });
    if (open) await invoker.run(useCases.openCampaign, editor, await of());
    return { id: made.id, itemId: made.landingItemId, of };
  }

  const create = (input: NewBar, by = editor) =>
    invoker.run(useCases.createAnnouncement, by, input);
  const named = ({ id, version }: Announcement) => ({ announcementId: id, baseVersion: version });
  const on = (bar: Announcement, by = editor) =>
    invoker.run(useCases.publishAnnouncement, by, named(bar));
  const off = (bar: Announcement, by = editor) =>
    invoker.run(useCases.unpublishAnnouncement, by, named(bar));
  const remove = (bar: Announcement, by = editor) =>
    invoker.run(useCases.deleteAnnouncement, by, named(bar));
  const update = (
    bar: Announcement,
    input: Omit<
      z.input<typeof useCases.updateAnnouncement.input>,
      'announcementId' | 'baseVersion'
    >,
    by = editor
  ) => invoker.run(useCases.updateAnnouncement, by, { ...named(bar), ...input });
  /** A bar that is on, for an item (an id) or an address. */
  const bar = async (target: string, input: Omit<NewBar, 'target'> = {}) =>
    on(await create({ target: to(target), ...input }));

  const showing = async (locale = 'nl', by: Principal = visitor) =>
    (await invoker.run(useCases.resolveAnnouncement, by, { locale })).announcement;
  const standing = async (announcement: Announcement, locale = 'nl') =>
    (
      await invoker.run(useCases.getAnnouncement, editor, {
        announcementId: announcement.id,
        locale,
      })
    ).standing;
  const states = async (locale = 'nl') =>
    Object.fromEntries(
      (await invoker.run(useCases.listAnnouncements, editor, { locale })).announcements.map((a) => [
        a.text.nl ?? a.standing.text,
        a.standing.state,
      ])
    );
  const trash = (itemId: string) => invoker.run(useCases.deleteItem, editor, { itemId });
  const check = (input: Omit<Parameters<typeof checkOf>[0], 'locale'>, locale = 'nl') =>
    checkOf({ locale, ...input });
  const checkOf = (input: z.input<typeof useCases.checkAnnouncement.input>) =>
    invoker.run(useCases.checkAnnouncement, editor, input);
  return {
    ...{ at, clock, invoker, editor, writer, visitor },
    ...{ item, event, change, publish, campaign, trash },
    ...{ create, on, off, remove, update, bar, showing, standing, states, check },
  };
}

const to = (target: string): NewBar['target'] =>
  /^[/h]/.test(target) ? { kind: 'url', href: target } : { kind: 'content', itemId: target };

describe('which bar shows (rule 5)', () => {
  it('lets a short event go before a long petition, and the petition returns', async () => {
    const t = setup();
    const petition = await t.campaign('teken', { closesAt: '2027-03-01T00:00:00Z' });
    await t.bar(petition.itemId, { text: { nl: 'Teken' } });
    const debate = await t.event('debat', '2027-01-14T20:00');
    await t.bar(debate, { text: { nl: 'Debat' }, startsAt: '2027-01-10T08:00:00Z' });

    expect(await t.showing()).toMatchObject({ text: 'Teken', kind: 'petition' });
    expect(await t.states()).toEqual({ Teken: 'showing', Debat: 'planned' });

    t.at('2027-01-10T08:00:00Z');
    expect(await t.showing()).toMatchObject({ text: 'Debat', kind: 'event' });
    expect(await t.states()).toEqual({ Teken: 'waiting', Debat: 'showing' });

    t.at('2027-01-14T19:00:00Z');
    expect((await t.showing())?.text).toBe('Teken');
    expect(await t.states()).toEqual({ Teken: 'showing', Debat: 'over' });
  });

  it('brings a bar that is switched on again to the front', async () => {
    const t = setup();
    const page = await t.item('over-ons');
    const old = await t.bar(page, { text: { nl: 'Oud' } });
    t.clock.advance(1000);
    await t.bar(page, { text: { nl: 'Nieuw' } });
    expect((await t.showing())?.text).toBe('Nieuw');
    t.clock.advance(1000);
    await t.on(await t.off(old));
    expect((await t.showing())?.text).toBe('Oud');
  });

  it('shows the one made last when two begin at the same moment', async () => {
    const t = setup();
    const page = await t.item('over-ons');
    const startsAt = '2027-01-02T08:00:00Z';
    const first = await t.create({ target: to(page), text: { nl: 'Eerst' }, startsAt });
    t.clock.advance(1000);
    const last = await t.create({ target: to(page), text: { nl: 'Laatst' }, startsAt });
    await t.on(last);
    await t.on(first);
    t.at(startsAt);
    expect((await t.showing())?.text).toBe('Laatst');
  });
});

describe('when each bar shows from now on', () => {
  it('says when an event takes over from a petition and when the petition returns', async () => {
    const t = setup();
    const petition = await t.campaign('teken', { closesAt: '2027-03-01T00:00:00Z' });
    const sign = await t.bar(petition.itemId);
    const debate = await t.event('debat', '2027-01-14T20:00');
    const come = await t.bar(debate, { startsAt: '2027-01-10T08:00:00Z' });
    const [begins, starts] = ['2027-01-10T08:00:00.000Z', '2027-01-14T19:00:00.000Z'];
    const event = { until: starts, after: sign.id };
    const again = { from: starts, until: '2027-03-01T00:00:00.000Z', after: come.id };

    expect(await t.standing(sign)).toMatchObject({
      follows: 'petition',
      turns: [{ from: null, until: begins, after: null }, again],
    });
    expect(await t.standing(come)).toMatchObject({
      follows: 'event',
      turns: [{ from: begins, ...event }],
    });
    t.at('2027-01-12T00:00:00Z');
    expect((await t.standing(sign)).turns).toEqual([again]);
    expect((await t.standing(come)).turns).toEqual([{ from: null, until: starts, after: null }]);
    t.at('2027-01-15T00:00:00Z');
    expect((await t.standing(sign)).turns).toEqual([{ ...again, from: null, after: null }]);
    expect((await t.standing(come)).turns).toEqual([]);
  });

  it('foresees what visitors get at every moment, however the bars overlap', async () => {
    const t = setup();
    const day = (n: number, hour = 8) => new Date(Date.UTC(2027, 0, n, hour)).toISOString();
    const page = await t.item('over-ons');
    const periods = [
      ...[[2, 25] as const, [3, 9] as const, [5, 7] as const, [6, 12] as const, [8, 10] as const],
      ...[[14, 15] as const, [14, 20] as const, [27, 28] as const, [28, 30] as const],
    ];
    const bars = [];
    for (const [from, until] of periods) {
      t.clock.advance(1000);
      const end = { kind: 'at' as const, at: day(until) };
      bars.push(await t.bar(page, { text: { nl: `${from}-${until}` }, startsAt: day(from), end }));
    }
    const turns = new Map<string, { from: string | null; until: string | null }[]>();
    for (const bar of bars) turns.set(bar.id, (await t.standing(bar)).turns);
    expect([...turns.values()].map((of) => of.length)).toEqual([3, 1, 1, 2, 1, 0, 1, 1, 1]);
    for (let n = 1; n <= 31; n++)
      for (const hour of [7, 8, 9]) {
        const now = day(n, hour);
        t.at(now);
        const foreseen = bars.filter((bar) =>
          turns.get(bar.id)!.some(({ from, until }) => from! <= now && now < until!)
        );
        expect(foreseen.map((bar) => bar.text.nl)).toEqual(
          [(await t.showing())?.text].filter(Boolean)
        );
      }
  });

  it('promises nothing it cannot know, and gives no turn to a bar that will not show', async () => {
    const t = setup();
    const petition = await t.campaign('teken');
    const open = await t.bar(petition.itemId);
    expect((await t.standing(open)).turns).toEqual([{ from: null, until: null, after: null }]);
    // Someone has to open it, or it is not published in this locale.
    const unopened = await t.campaign('later', { open: false });
    expect((await t.standing(await t.bar(unopened.itemId))).turns).toEqual([]);
    expect((await t.standing(await t.bar(await t.item('hier')), 'en')).turns).toEqual([]);
    // It begins when its event has started; it ends before the one in front of it does.
    const debate = await t.event('debat', '2027-01-14T20:00');
    const late = await t.bar(debate, { startsAt: '2027-01-15T08:00:00Z' });
    expect(await t.standing(late)).toMatchObject({ state: 'planned', turns: [] });
    const earlier = await t.bar('/steun', {
      text: { nl: 'Steun' },
      startsAt: '2026-12-30T00:00:00Z',
    });
    expect(await t.standing(earlier)).toMatchObject({ state: 'waiting', turns: [] });
  });
});

describe('checking a bar before it is saved', () => {
  it('says what it takes over, how long it runs and what happens to the one that shows', async () => {
    const t = setup();
    const petition = await t.campaign('teken', { closesAt: '2027-03-01T00:00:00Z' });
    const sign = await t.bar(petition.itemId);
    const debate = await t.event('debat', '2027-01-14T20:00', {
      featured: { title: { nl: 'Kom naar het debat' } },
    });
    const starts = '2027-01-14T19:00:00.000Z';
    const target = to(debate);
    const checked = await t.check({ target });
    expect(checked).toMatchObject({
      announcement: {
        kind: 'event',
        text: 'Kom naar het debat',
        eventStartsAt: '2027-01-14T20:00',
      },
      standing: { state: 'showing', turns: [{ from: null, until: starts, after: null }] },
      defaults: {
        text: { text: 'Kom naar het debat', source: 'featured' },
        end: { kind: 'target' },
        endsAt: starts,
        follows: 'event',
      },
      showing: {
        id: sign.id,
        text: 'Red het park',
        standing: { state: 'waiting', turns: [{ from: starts, after: checked.announcement!.id }] },
      },
    });
    // With words, a begin and an end of its own, beside what it would get without them; the one
    // that shows keeps its place until then.
    const end = { kind: 'at' as const, at: '2027-01-12T08:00:00Z' };
    const own = { text: { nl: 'Kom!' }, startsAt: '2027-01-10T08:00:00Z', end };
    expect(await t.check({ target, ...own })).toMatchObject({
      announcement: { text: 'Kom!' },
      defaults: { text: { text: 'Kom naar het debat' }, endsAt: starts },
      standing: { state: 'planned', turns: [{ after: sign.id }] },
      showing: {
        standing: {
          state: 'showing',
          turns: [{ from: null }, { from: '2027-01-12T08:00:00.000Z' }],
        },
      },
    });
    // Nothing is kept of it.
    expect(await t.states()).toEqual({ 'Red het park': 'showing' });
    expect((await t.showing())?.id).toBe(sign.id);
  });

  it('takes the fields as a change of the bar they are of', async () => {
    const t = setup();
    const page = await t.item('over-ons');
    const old = await t.bar(page, { text: { nl: 'Oud' } });
    t.clock.advance(1000);
    const live = await t.bar(page, { text: { nl: 'Nieuw' } });
    const of = { announcementId: live.id, target: to(page) };
    // It shows itself, so there is no other to tell about; its begin stays the one it had.
    expect(await t.check({ ...of, text: { nl: 'Anders' } })).toMatchObject({
      announcement: { id: live.id, text: 'Anders' },
      defaults: { end: { kind: 'at', at: '2027-01-15T12:00:01.000Z' }, follows: null },
      standing: { state: 'showing', startsAt: live.publishedAt },
      showing: null,
    });
    // A draft is checked as if it were switched on now.
    const draft = await t.off(live);
    expect(await t.check({ ...of, text: live.text })).toMatchObject({
      standing: { state: 'showing' },
      showing: { id: old.id, standing: { state: 'waiting' } },
    });
    expect((await t.standing(draft)).state).toBe('draft');
  });

  it('has the words of a campaign that still has to open, since it shows only from then', async () => {
    const t = setup();
    const { itemId } = await t.campaign('teken', { open: false });
    const checked = await t.check({ target: to(itemId) });
    expect(checked).toMatchObject({
      announcement: { kind: 'petition', text: 'Red het park' },
      standing: { state: 'planned', startsAt: null, turns: [] },
    });
    // With an end of its own it shows now, while nobody can sign: then it announces a page.
    const end = { kind: 'at' as const, at: '2027-02-01T08:00:00Z' };
    expect(await t.check({ target: to(itemId), end })).toMatchObject({
      announcement: { kind: 'page', campaignId: null },
      standing: { state: 'showing' },
    });
  });

  it('answers a period in which it never shows, and refuses what it cannot answer', async () => {
    const t = setup();
    const debate = await t.event('debat', '2027-01-14T20:00');
    const never = { startsAt: '2027-01-20T08:00:00Z' };
    expect((await t.check({ target: to(debate), ...never })).standing.turns).toEqual([]);
    const before = { kind: 'at' as const, at: '2027-01-19T08:00:00Z' };
    const text = { nl: 'Steun ons' };
    const checked = await t.check({ target: to('/steun-ons'), text, end: before, ...never });
    expect(checked).toMatchObject({ announcement: { text: 'Steun ons' }, standing: { turns: [] } });
    // An address has no title, and an item none in a locale it is not published in.
    const nothing = { announcement: null, defaults: { text: null }, standing: { turns: [] } };
    expect(await t.check({ target: to('/steun-ons') })).toMatchObject(nothing);
    expect(await t.check({ target: to(debate) }, 'en')).toMatchObject(nothing);

    const gone = exampleId(0x99);
    await expectCode(
      t.check({ target: to(gone) }),
      'invalid_input',
      'site.announcement.target.unknown'
    );
    await expectCode(t.check({ target: to(debate), announcementId: gone }), 'not_found');
    // An address ends with nothing, so it gets the end of a new bar.
    expect(
      (await t.check({ target: to('/steun-ons'), text, end: { kind: 'target' } })).standing
    ).toMatchObject({ endsAt: '2027-01-15T12:00:00.000Z', follows: null });
  });
});

describe('checking a change of where the bar that shows leads', () => {
  it('names no other bar: visitors see this one until the change is saved', async () => {
    for (const first of ['item', 'address']) {
      const t = setup();
      await t.bar(await t.item('over-ons'), { text: { nl: 'Wacht erachter' } });
      t.clock.advance(1000);
      const from = first === 'item' ? await t.item('eerst') : '/steun';
      const live = await t.bar(from, { text: { nl: 'Nu te zien' } });
      for (const next of [from, await t.item('ander'), '/elders']) {
        const change = { announcementId: live.id, target: to(next), text: live.text };
        expect((await t.check(change)).showing, `${first} to ${next}`).toBeNull();
      }
    }
  });
});

describe('when a bar ends (rule 4)', () => {
  it('ends a petition bar when someone closes the campaign before its closing date', async () => {
    const t = setup();
    const petition = await t.campaign('teken', { closesAt: '2027-03-01T00:00:00Z' });
    const bar = await t.bar(petition.itemId);
    expect(await t.standing(bar)).toMatchObject({
      state: 'showing',
      startsAt: START,
      endsAt: '2027-03-01T00:00:00.000Z',
    });
    t.clock.advance(1000);
    await t.invoker.run(useCases.closeCampaign, t.editor, await petition.of());
    expect(await t.showing()).toBeNull();
    expect((await t.standing(bar)).state).toBe('over');
  });

  it('ends a petition bar at the closing date', async () => {
    const t = setup();
    const petition = await t.campaign('teken', { closesAt: '2027-01-20T00:00:00Z' });
    await t.bar(petition.itemId);
    t.at('2027-01-19T23:59:59Z');
    expect(await t.showing()).not.toBeNull();
    t.at('2027-01-20T00:00:00Z');
    expect(await t.showing()).toBeNull();
  });

  it('waits for a campaign that is not open yet', async () => {
    const t = setup();
    const petition = await t.campaign('teken', { open: false });
    const bar = await t.bar(petition.itemId);
    expect(await t.showing()).toBeNull();
    // Someone has to open it, so there is no moment to name.
    expect(await t.standing(bar)).toMatchObject({ state: 'planned', startsAt: null });
    await t.invoker.run(useCases.updateCampaign, t.editor, {
      ...(await petition.of()),
      window: { opensAt: '2027-01-05T08:00:00Z', closesAt: null },
    });
    await t.invoker.run(useCases.openCampaign, t.editor, await petition.of());
    expect(await t.standing(bar)).toMatchObject({
      state: 'planned',
      startsAt: '2027-01-05T08:00:00.000Z',
      endsAt: null,
    });
    t.at('2027-01-05T08:00:00Z');
    expect((await t.showing())?.kind).toBe('petition');
  });

  it('ends an event bar when the event starts on the clock of the site', async () => {
    const t = setup();
    const debate = await t.event('debat', '2027-01-14T20:00');
    const bar = await t.bar(debate);
    expect((await t.standing(bar)).endsAt).toBe('2027-01-14T19:00:00.000Z');
    t.at('2027-01-14T18:59:59Z');
    expect(await t.showing()).not.toBeNull();
    t.at('2027-01-14T19:00:00Z');
    expect(await t.showing()).toBeNull();

    // The same page on a site in New York: eight in the evening is five hours later there.
    const admin = principal({ capabilities: ['tenant:admin'] });
    await t.invoker.run(useCases.updateSiteGeneral, admin, {
      baseVersion: 0,
      general: { timeZone: 'America/New_York' },
    });
    expect(await t.showing()).not.toBeNull();
    t.at('2027-01-15T01:00:00Z');
    expect(await t.showing()).toBeNull();
  });

  it('gives a new bar without an end one that fits its target', async () => {
    const t = setup();
    const open = await t.campaign('teken');
    const closed = await t.campaign('gesloten');
    await t.invoker.run(useCases.closeCampaign, t.editor, await closed.of());
    const endOf = async (target: string, startsAt?: string) =>
      (await t.create({ target: to(target), ...(startsAt ? { startsAt } : {}) })).end;
    const target = { kind: 'target' };
    expect(await endOf(open.itemId)).toEqual(target);
    expect(await endOf(await t.event('debat', '2027-01-14T20:00'))).toEqual(target);

    const fortnight = { kind: 'at', at: '2027-01-15T12:00:00.000Z' };
    expect(await endOf('/steun-ons')).toEqual(fortnight);
    expect(await endOf(await t.item('over-ons'))).toEqual(fortnight);
    // Nothing left to follow, so a bar about the result does not end at once.
    expect(await endOf(closed.itemId)).toEqual(fortnight);
    expect(await endOf(await t.event('geweest', '2026-12-14T20:00'))).toEqual(fortnight);
    expect(await endOf('/steun-ons', '2027-02-01T09:00:00+01:00')).toEqual({
      kind: 'at',
      at: '2027-02-15T08:00:00.000Z',
    });
  });

  it('keeps an end of its own: a festival while it runs, a closed petition as its page', async () => {
    const t = setup();
    const end = { kind: 'at' as const, at: '2027-01-17T22:00:00Z' };
    await t.bar(await t.event('festival', '2027-01-14T20:00'), { end });
    const petition = await t.campaign('teken');
    t.clock.advance(1000);
    const result = await t.bar(petition.itemId, { end });
    expect(await t.showing()).toMatchObject({ kind: 'petition', campaignId: petition.id });
    await t.invoker.run(useCases.closeCampaign, t.editor, await petition.of());
    // Nobody can sign any more, so it no longer asks for it.
    expect(await t.showing()).toMatchObject({ kind: 'page', campaignId: null });

    await t.off(result);
    t.at('2027-01-16T12:00:00Z');
    expect(await t.showing()).toMatchObject({ kind: 'event', eventStartsAt: '2027-01-14T20:00' });
    t.at(end.at);
    expect(await t.showing()).toBeNull();
  });

  it('ends a page that is both an event and a campaign with whichever comes first', async () => {
    const t = setup();
    const debate = await t.event('debat', '2027-01-14T20:00');
    const made = await t.invoker.run(useCases.createCampaign, t.editor, {
      kind: 'signup',
      landingItemId: debate,
      window: { opensAt: null, closesAt: '2027-01-20T00:00:00Z' },
    });
    const bar = await t.create({ target: to(debate) });
    expect(await t.standing(bar)).toMatchObject({
      endsAt: '2027-01-14T19:00:00.000Z',
      follows: 'event',
    });
    await t.invoker.run(useCases.updateCampaign, t.editor, {
      campaignId: made.id,
      baseUpdatedAt: made.updatedAt,
      window: { opensAt: null, closesAt: '2027-01-12T00:00:00Z' },
    });
    expect(await t.standing(bar)).toMatchObject({
      endsAt: '2027-01-12T00:00:00.000Z',
      follows: 'signup',
    });
  });

  it('keeps the date of an event while people can sign up for it', async () => {
    const t = setup();
    const debate = await t.event('debat', '2027-01-14T20:00');
    const form = await t.invoker.run(useCases.createForm, t.editor, {
      kind: 'signup',
      name: { nl: 'Aanmelden' },
    });
    const made = await t.invoker.run(useCases.createCampaign, t.editor, {
      kind: 'signup',
      landingItemId: debate,
      formId: form.id,
    });
    const opened = { campaignId: made.id, baseUpdatedAt: made.updatedAt };
    await t.invoker.run(useCases.openCampaign, t.editor, opened);
    await t.bar(debate);
    expect(await t.showing()).toMatchObject({
      kind: 'signup',
      campaignId: made.id,
      eventStartsAt: '2027-01-14T20:00',
    });
  });
});

describe('what a bar says (rule 3)', () => {
  it('takes its own words, else the featured title, else the title, per locale', async () => {
    const t = setup();
    const title = { nl: 'Lang verhaal over het park', en: 'Long read about the park' };
    const article = await t.item('verhaal', {
      ...{ type: 'article', title, ...TWO },
      featured: { title: { nl: 'Het park' } },
    });
    const bar = await t.bar(article);
    const target = { kind: 'content', itemId: article, type: 'article', slug: 'verhaal' };
    expect(await t.showing()).toEqual({
      id: bar.id,
      kind: 'article',
      label: null,
      text: 'Het park',
      action: null,
      target: { ...target, locale: 'nl' },
      campaignId: null,
      eventStartsAt: null,
    });
    expect((await t.showing('en'))?.text).toBe(title.en);

    await t.update(bar, {
      label: { nl: 'Nieuw' },
      text: { nl: 'Lees over het park' },
      action: { nl: 'Lees het' },
    });
    expect(await t.showing()).toMatchObject({
      label: 'Nieuw',
      text: 'Lees over het park',
      action: 'Lees het',
    });
    // The other language keeps what it inherits; no locale stands in for another.
    expect(await t.showing('en')).toMatchObject({ label: null, text: title.en, action: null });
  });

  it('follows the published title, never a draft of it', async () => {
    const t = setup();
    const page = await t.item('over-ons', { title: { nl: 'Over ons' } });
    await t.bar(page);
    await t.change(page, { title: { nl: 'Wie we zijn' } });
    expect((await t.showing())?.text).toBe('Over ons');
    await t.publish(page, ['nl']);
    expect((await t.showing())?.text).toBe('Wie we zijn');
  });

  it('shows a bar for an address only in a locale that has a text', async () => {
    const t = setup();
    const bar = await t.bar('https://example.org/actie', { text: { nl: 'Doe mee' } });
    expect(await t.showing()).toMatchObject({
      kind: 'url',
      text: 'Doe mee',
      target: { kind: 'url', href: 'https://example.org/actie' },
    });
    expect(await t.showing('en')).toBeNull();
    expect(await t.standing(bar, 'en')).toMatchObject({ state: 'hidden', text: null });
  });

  it('refuses words that are too long, and does not cut a long title', async () => {
    const t = setup();
    const title =
      'Een titel die ruim langer is dan de tachtig tekens die een eigen tekst mag hebben, dus ongekort';
    const page = await t.item('lang', { title: { nl: title } });
    for (const words of [
      { label: { nl: 'x'.repeat(25) } },
      { text: { nl: 'x'.repeat(81) } },
      { action: { nl: 'x'.repeat(25) } },
      { text: { nl: ' ' } },
    ])
      await expectCode(t.create({ target: to(page), ...words }), 'invalid_input');
    await t.bar(page);
    expect((await t.showing())?.text).toBe(title);
  });
});

describe('whether its target is visible (rules 2 and 6)', () => {
  it('shows nothing for a target that is offline or in another locale, and holds no other back', async () => {
    const t = setup();
    await t.bar(await t.item('over-ons', { title: { nl: 'Over', en: 'About' }, ...TWO }));
    t.clock.advance(1000);
    const page = await t.item('nieuws', { title: { nl: 'Nieuws', en: 'News' }, ...TWO }, ['nl']);
    const bar = await t.bar(page);
    expect((await t.showing())?.text).toBe('Nieuws');
    expect((await t.showing('en'))?.text).toBe('About');
    expect(await t.standing(bar, 'en')).toMatchObject({ state: 'hidden', text: null });

    await t.invoker.run(useCases.unpublishItem, t.editor, { itemId: page, locale: 'nl' });
    expect((await t.showing())?.text).toBe('Over');
    expect((await t.standing(bar)).state).toBe('hidden');
  });

  it('announces a restricted article by its title, and a restricted event without its date', async () => {
    const t = setup();
    const access = { level: 'members' };
    const teaser = {
      type: 'article',
      title: { nl: 'Dossier' },
      lead: { nl: 'Waar het over gaat' },
    };
    await t.bar(await t.item('dossier', { ...teaser, access }));
    expect(await t.showing()).toMatchObject({ kind: 'article', text: 'Dossier' });
    t.clock.advance(1000);
    const evening = await t.event('ledenavond', '2027-01-14T20:00', { access });
    const bar = await t.bar(evening);
    expect(await t.showing()).toMatchObject({
      kind: 'event',
      text: 'ledenavond',
      eventStartsAt: null,
    });
    // An editor may read the page, and is told when the bar ends; it does end then.
    expect((await t.standing(bar)).endsAt).toBe('2027-01-14T19:00:00.000Z');
    t.at('2027-01-14T19:00:00Z');
    expect((await t.showing())?.text).toBe('Dossier');
  });

  it('refuses a target that is unknown, a zone or in the trash', async () => {
    const t = setup();
    const unknown = (p: Promise<unknown>) =>
      expectCode(p, 'invalid_input', 'site.announcement.target.unknown');
    await unknown(t.create({ target: to(exampleId(0x404)) }));
    await unknown(t.create({ target: to(await t.item('zone', { profile: 'zone' })) }));
    const page = await t.item('verdwenen');
    const draft = await t.create({ target: to(page) });
    await t.trash(page);
    await unknown(t.on(draft));
    expect((await t.standing(draft)).text).toBeNull();
    await expectCode(
      t.create({ target: { kind: 'url', href: 'http://example.org' } }),
      'invalid_input',
      'site.chrome.href.invalid'
    );
  });
});

describe('who may do what (rule 8)', () => {
  it('lets a writer keep drafts, and asks the right to publish for what visitors see', async () => {
    const t = setup();
    const page = await t.item('over-ons');
    const draft = await t.update(await t.create({ target: to(page) }, t.writer), {}, t.writer);
    await expectCode(t.on(draft, t.writer), 'forbidden');
    const live = await t.on(draft);
    const refused = 'site.announcement.forbidden.content-publish';
    await expectCode(t.update(live, { text: { nl: 'Anders' } }, t.writer), 'forbidden', refused);
    await expectCode(t.remove(live, t.writer), 'forbidden', refused);
    await expectCode(t.off(live, t.writer), 'forbidden');
    await t.remove(await t.off(live), t.writer);
  });

  it('shows a visitor the bar and nothing else', async () => {
    const t = setup();
    const bar = await t.bar(await t.item('over-ons'));
    expect((await t.showing('nl', t.visitor))?.id).toBe(bar.id);
    const { listAnnouncements, getAnnouncement } = useCases;
    const get = { announcementId: bar.id, locale: 'nl' };
    await expectCode(t.invoker.run(listAnnouncements, t.visitor, { locale: 'nl' }), 'forbidden');
    await expectCode(t.invoker.run(getAnnouncement, t.visitor, get), 'forbidden');
  });
});

describe('a page without the bar (rule 7)', () => {
  it('says so on the published item, and leaves the bar of the site alone', async () => {
    const t = setup();
    await t.item('petitie', { announcement: false });
    await t.item('gewoon');
    const bar = await t.bar('/steun-ons', { text: { nl: 'Steun ons' } });
    const read = (slug: string) =>
      t.invoker.run(useCases.getPublished, t.visitor, { type: 'page', slug, locale: 'nl' });
    expect(await read('petitie')).toHaveProperty('announcement', false);
    expect(await read('gewoon')).not.toHaveProperty('announcement');
    expect((await t.showing())?.id).toBe(bar.id);
  });
});

describe('the trash (rule 9)', () => {
  const HELD = 'content.delete.announcement';

  it('keeps the target of a bar that is on, and names the bar', async () => {
    const t = setup();
    const page = await t.item('over-ons', { title: { nl: 'Over ons' } });
    const showing = await t.bar(page, { text: { nl: 'Kom langs' } });
    const planned = await t.bar(page, { startsAt: '2027-02-01T00:00:00Z' });
    const refusal = await expectCode(t.trash(page), 'conflict', HELD);
    expect(refusal.issues[0]!.params).toEqual({ count: '2', announcements: 'Kom langs, Over ons' });
    await t.off(showing);
    await expectCode(t.trash(page), 'conflict', HELD);
    // A draft and a bar that is over hold nothing.
    t.at('2027-02-14T23:59:59Z');
    await expectCode(t.trash(page), 'conflict', HELD);
    t.at('2027-02-15T00:00:00Z');
    expect((await t.standing(planned)).state).toBe('over');
    await t.trash(page);
  });

  it('keeps an event until every start it has is behind it', async () => {
    const t = setup();
    const debate = await t.event('debat', '2027-01-14T20:00');
    await t.bar(debate);
    t.at('2027-01-14T18:59:59Z');
    await expectCode(t.trash(debate), 'conflict', HELD);
    // Moved to a later date in a draft that is not published yet: the bar will be needed again.
    await t.change(debate, { event: { startsAt: '2027-01-21T20:00' } });
    t.at('2027-01-14T19:00:00Z');
    expect(await t.showing()).toBeNull();
    await expectCode(t.trash(debate), 'conflict', HELD);
    t.at('2027-01-21T19:00:00Z');
    await t.trash(debate);
  });

  it('lets the page of an archived campaign go', async () => {
    const t = setup();
    const petition = await t.campaign('teken');
    await t.bar(petition.itemId);
    await t.invoker.run(useCases.archiveCampaign, t.editor, await petition.of());
    await t.trash(petition.itemId);
    expect(await t.showing()).toBeNull();
  });
});

describe('making and changing a bar (rules 1 and 4)', () => {
  it('refuses a save on an older version, and says nothing changed when nothing did', async () => {
    const t = setup();
    const draft = await t.create({ target: to(await t.item('over-ons')) });
    expect(draft).toMatchObject({ version: 1, publishedAt: null });
    const saved = await t.update(draft, { text: { nl: 'Eerste' } });
    expect(saved.version).toBe(2);
    const late = 'site.announcement.conflict';
    await expectCode(t.update(draft, { text: { nl: 'Tweede' } }), 'conflict', late);
    await expectCode(t.on(draft), 'conflict', late);
    await expectCode(t.remove(draft), 'conflict', late);
    const live = await t.on(saved);
    expect(live).toMatchObject({ version: 3, publishedAt: START, text: { nl: 'Eerste' } });
    await expectCode(t.off(saved), 'conflict', late);
    expect(await t.on(live)).toEqual(live);
    const off = await t.off(live);
    expect(await t.off(off)).toEqual(off);
    await t.remove(off);
    await expectCode(t.off(off), 'not_found');
  });

  it('refuses an end that is missing, before the begin or already past', async () => {
    const t = setup();
    const page = to(await t.item('over-ons'));
    const invalid = (p: Promise<unknown>, rule: string) =>
      expectCode(p, 'invalid_input', `site.announcement.${rule}`);
    const end = { kind: 'target' } as const;
    await invalid(t.create({ target: page, end }), 'end.required');
    await invalid(t.create({ target: to('/steun-ons'), end }), 'end.required');
    const startsAt = '2027-01-10T00:00:00Z';
    const before = { kind: 'at', at: startsAt } as const;
    await invalid(t.create({ target: page, startsAt, end: before }), 'end.before-begin');
    // The default end is fourteen days on, so a later begin needs a later end with it.
    const draft = await t.create({ target: page });
    await invalid(t.update(draft, { startsAt: '2027-02-01T00:00:00Z' }), 'end.before-begin');

    t.at('2027-01-15T12:00:00Z');
    await expectCode(t.on(draft), 'conflict', 'site.announcement.over');
    const debate = await t.event('debat', '2027-01-14T20:00');
    await expectCode(
      t.on(await t.create({ target: to(debate), end })),
      'conflict',
      'site.announcement.over'
    );
  });

  it('asks a text of a bar for an address before it goes on', async () => {
    const t = setup();
    const draft = await t.create({ target: to('/steun-ons') });
    await expectCode(t.on(draft), 'invalid_input', 'site.announcement.text.required');
    const live = await t.on(await t.update(draft, { text: { nl: 'Steun ons' } }));
    await expectCode(
      t.update(live, { text: {} }),
      'invalid_input',
      'site.announcement.text.required'
    );
    // A page has a title to fall back on.
    expect(await t.update(live, { text: {}, target: to(await t.item('over-ons')) })).toMatchObject({
      text: {},
    });
  });

  it('lists the newest first, a page at a time, and places each among all of them', async () => {
    const t = setup();
    const page = await t.item('over-ons');
    for (const text of ['Een', 'Twee', 'Drie']) {
      await t.bar(page, { text: { nl: text } });
      t.clock.advance(1000);
    }
    const list = (offset: number) =>
      t.invoker.run(useCases.listAnnouncements, t.editor, { locale: 'nl', offset, limit: 2 });
    const seen = ({ announcements, nextOffset }: Awaited<ReturnType<typeof list>>) => [
      ...announcements.map((a) => `${a.text.nl} ${a.standing.state}`),
      nextOffset,
    ];
    expect(seen(await list(0))).toEqual(['Drie showing', 'Twee waiting', 2]);
    // The one that shows is on the first page; the second still knows.
    expect(seen(await list(2))).toEqual(['Een waiting', null]);
  });
});
