// The campaign pack for every combination of what a site can ask for: every filling passes the
// check any other text would have to pass, every page that is made is published and reachable, and
// no page speaks of a part the site did not ask for.

import { describe, expect, it } from 'vitest';
import { Invoker } from '../invoke.js';
import { FakeClock, MemoryUnitOfWork, adminOf } from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { starterCopy } from './copy.js';
import { StarterFilling } from './filling.js';
import {
  StarterGoal,
  StarterInput,
  StarterTopic,
  starterParts,
  type StarterParts,
} from './model.js';
import { campaignPack } from './pack.js';
import { placeSite } from './runner.js';
import { TOPIC_LOOKS } from './topics/index.js';

const NOW = new Date('2027-01-05T10:00:00.000Z');
/** An AVIF's first bytes: all the memory image processor reads of one. */
const PHOTO = new TextEncoder().encode('\0\0\0\x1cftypavif');
const topics = Object.keys(TOPIC_LOOKS) as StarterTopic[];

const PARTS = ['petition', 'news', 'newsletter'] as const;
/** Every choice of parts: seven, because choosing none is choosing all. */
const choices = [1, 2, 3, 4, 5, 6, 7].map((bits) => PARTS.filter((_, i) => bits & (1 << i)));
/** Every site that can be asked for: a topic that is added is held to all of this at once. */
const sites = topics.flatMap((topic) => choices.map((goals) => [topic, goals] as const));

const ask = (change: Partial<StarterInput> = {}): StarterInput =>
  StarterInput.parse({
    name: 'Vrienden van het Wilgenpark',
    locale: 'nl',
    topic: 'nature_climate',
    ...change,
  });

async function place(input: StarterInput) {
  const uow = new MemoryUnitOfWork({ clock: new FakeClock(NOW) });
  const invoker = new Invoker(buildRegistry(), uow);
  const admin = adminOf();
  const site = campaignPack(input, NOW);
  const placed = await placeSite(invoker, admin, site, { load: async () => PHOTO, now: NOW });
  const documents = await Promise.all(
    placed.items.map(async ({ key, item }) => {
      const { revision } = await invoker.run(useCases.getItem, admin, { itemId: item.id });
      return [key, revision.document] as const;
    })
  );
  return { invoker, admin, placed, documents: Object.fromEntries(documents) };
}

/** Every text a visitor could read, in one string. */
const allText = (documents: Record<string, unknown>) => JSON.stringify(documents).toLowerCase();

describe('the fillings', () => {
  it.each(sites)('%s with %j passes the check for any text', (topic, goals) => {
    const { filling, photos } = starterCopy('nl')!.topics[topic]!;
    expect(StarterFilling.safeParse(filling(starterParts(goals))).error).toBeUndefined();
    expect(Object.keys(photos).sort()).toEqual(Object.keys(TOPIC_LOOKS[topic]!.photos).sort());
  });

  it('has the article about the examples within the same lengths', () => {
    for (const petition of [true, false])
      for (const replaces of [true, false]) {
        const article = starterCopy('nl')!.howTo({ petition, replaces });
        expect(StarterFilling.shape.news.safeParse([article, article]).error).toBeUndefined();
      }
  });

  it.each([
    ['a link', 'Kijk op https://voorbeeld.nl'],
    ['a site', 'Kijk op www.voorbeeld.nl'],
    ['an address', 'Mail ons op info@voorbeeld.nl'],
    ['a phone number', 'Bel 010 123 45 67'],
    ['nothing at all', '  '],
    ['a text that is too long', 'a'.repeat(111)],
  ])('refuses %s', (_, footer) => {
    const words = starterCopy('nl')!.topics.nature_climate!.filling(starterParts([]));
    expect(StarterFilling.safeParse({ ...words, footer }).success).toBe(false);
  });
});

describe('the parts of a site', () => {
  it('are what was asked for, and all of them when nothing was', () => {
    const none: StarterParts = { petition: false, news: false, newsletter: false };
    expect(starterParts(['news'])).toEqual({ ...none, news: true });
    expect(starterParts([])).toEqual({ petition: true, news: true, newsletter: true });
    // Donations come later and make nothing: this site asked for none of the three.
    expect(starterParts(['donations_later'])).toEqual(starterParts([]));
    expect(starterParts(StarterGoal.options)).toEqual(starterParts([]));
  });

  it.each(sites)('%s with %j: every page is published and in reach', async (topic, goals) => {
    const { invoker, admin, placed, documents } = await place(ask({ topic, goals }));
    const has = starterParts(goals);
    expect(Object.keys(documents).sort()).toEqual(
      [
        'home',
        'about',
        'how-to',
        ...(has.petition ? ['petition'] : []),
        ...(has.news ? ['news', 'first', 'second'] : []),
      ].sort()
    );
    expect(placed.items.map(({ item }) => item.publication[0]!.status)).toEqual(
      placed.items.map(() => 'published')
    );

    const text = allText(documents);
    // "Petitie" and "tekenen" only where there is one to sign; the same for the newsletter.
    expect(/petitie|teken(en|t)?\b|handtekening/.test(text)).toBe(has.petition);
    expect(text.includes('nieuwsbrief')).toBe(has.newsletter && (has.petition || has.news));
    expect(text.includes('signup-form')).toBe(has.newsletter);

    const { document } = await invoker.run(useCases.getNavigation, admin, {});
    const target = (key: string) => ({ kind: 'content', itemId: placed.refs.item(key) });
    expect(
      document.menus.flatMap((menu) => menu.nodes.map((n) => 'target' in n && n.target))
    ).toEqual([
      ...(has.news ? [target('news')] : []),
      target('about'),
      ...(has.petition ? [target('petition')] : []),
    ]);
    // The article about the examples is on the home page: between the news, or by itself.
    const home = JSON.stringify(documents['home']!.blocks);
    expect(home.includes(placed.refs.item('how-to'))).toBe(!has.news);
    expect(home.includes('campaign-card')).toBe(has.petition);

    const { campaigns } = await invoker.run(useCases.listCampaigns, admin, {});
    expect(campaigns.map((c) => c.participation.state)).toEqual(has.petition ? ['open'] : []);
    const { forms } = await invoker.run(useCases.listForms, admin, {});
    expect(forms.map((f) => f.kind).sort()).toEqual([
      ...(has.petition ? ['petition'] : []),
      ...(has.newsletter ? ['signup'] : []),
    ]);
  });
});

describe('the campaign pack', () => {
  it('opens with the petition, dates its articles from now and credits every photo', async () => {
    const { invoker, admin, placed, documents } = await place(ask());
    expect(documents['home']).toMatchObject({
      title: { nl: 'Vrienden van het Wilgenpark' },
      presentation: {
        header: 'split',
        action: { target: { kind: 'item', itemId: placed.refs.item('petition') } },
      },
    });
    const dated = ['first', 'second', 'how-to'].map(
      (key) => placed.items.find((s) => s.key === key)!.item.publication[0]!.firstPublishedAt
    );
    expect(dated).toEqual([
      '2027-01-05T10:00:00.000Z',
      '2027-01-04T10:00:00.000Z',
      '2027-01-03T10:00:00.000Z',
    ]);
    const { items } = await invoker.run(useCases.listMedia, admin, { kind: 'image' });
    expect(items).toHaveLength(4);
    for (const photo of items)
      expect(photo).toMatchObject({
        credit: { photographer: expect.any(String) },
        licence: { code: 'cc0' },
        source: expect.stringMatching(/^https:/),
        // Chosen for the photo: without a point a wide header shows bars beside it.
        focal: { mode: 'explicit' },
      });
  });

  it('opens with what the organisation is when there is no petition', async () => {
    const { documents } = await place(ask({ goals: ['news', 'newsletter'] }));
    expect(documents['home']!.lead).toEqual(documents['about']!.lead);
    expect(documents['home']!.presentation).not.toHaveProperty('action');
  });

  it.each([
    ['association', 'Ons bestuur'],
    ['union_party', 'Ons bestuur'],
    ['newsroom', 'Onze redactie'],
    ['residents', 'Ons team'],
    ['company', 'Ons team'],
    [undefined, 'Ons team'],
  ] as const)('introduces of a %s: %s', (organisation, heading) => {
    const about = campaignPack(ask({ organisation }), NOW).items.find((i) => i.key === 'about')!;
    const anyRef = new Proxy({}, { get: () => () => '00000000-0000-4000-8000-000000000000' });
    expect(JSON.stringify(about.document(anyRef as never))).toContain(heading);
  });

  it('speaks of old addresses only to a site that replaces one', async () => {
    const howTo = async (website_plan: StarterInput['website_plan']) =>
      JSON.stringify((await place(ask({ website_plan }))).documents['how-to']);
    expect(await howTo('replace')).toContain('oude adressen');
    expect(await howTo('beside')).not.toContain('oude adressen');
  });

  it("takes a site's own words instead of the topic's", async () => {
    const texts = {
      ...starterCopy('nl')!.topics.nature_climate!.filling(starterParts([])),
      footer: 'Laat de 84 bomen staan.',
      petition: {
        title: 'Laat de 84 bomen staan',
        lead: 'In het Wilgenpark moeten 84 bomen plaatsmaken voor een parkeerterrein.',
        paragraphs: ['Wat er nu staat, kun je niet terugkopen.'],
        ask: 'Wij vragen de wethouder',
        demands: ['de 84 bomen te laten staan.'],
      },
    };
    const { invoker, admin, documents } = await place(ask({ texts }));
    expect(documents['petition']).toMatchObject({ title: { nl: 'Laat de 84 bomen staan' } });
    expect(JSON.stringify(documents['petition'])).toContain('Wij vragen de wethouder');
    const { value } = await invoker.run(useCases.getSiteChrome, admin, {});
    expect(value.footer).toEqual({ nl: 'Laat de 84 bomen staan.' });
  });

  it('keeps a long name out of the footer title only', async () => {
    const name = `Vereniging ${'a'.repeat(180)}`;
    const { invoker, admin, documents } = await place(ask({ name }));
    expect(documents['home']!.title).toEqual({ nl: name });
    const { document } = await invoker.run(useCases.getNavigation, admin, {});
    expect(document.placements.footer[0]!.title!['nl']).toHaveLength(120);
  });

  it('names the language or the topic it has no examples for', () => {
    expect(() => campaignPack(ask({ locale: 'fy' }), NOW)).toThrow('no examples in "fy" yet');
    expect(() => campaignPack(ask({ topic: 'other' }), NOW)).toThrow('no examples about "other"');
    // A regional form of a language we have.
    expect(campaignPack(ask({ locale: 'nl-BE' }), NOW).locales).toEqual(['nl-BE']);
  });
});
