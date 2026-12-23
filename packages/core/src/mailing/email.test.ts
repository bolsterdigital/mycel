// What an item becomes as mail: every block type of the registry turns into an e-mail
// form or a sentence linking to the web version, so a new type cannot drop out of mail unnoticed;
// references fail closed as on the site; a chart keeps its table in the notation of the site and
// links to its drawing; `mailing.email.get` renders the latest revision through the port and
// needs only `content:read`.

import { beforeAll, describe, expect, it } from 'vitest';
import { BLOCK_TYPES, type BlockType } from '../content/blocks.js';
import { chartExamples, type ChartProps } from '../content/blocks/chart.js';
import { ContentDocument } from '../content/model.js';
import { Invoker } from '../invoke.js';
import { systemPrincipal } from '../principal.js';
import {
  EMAIL_SITE,
  emailExamples,
  MemoryUnitOfWork,
  pageDocument,
  principal,
  TENANT,
  type EmailExample,
} from '../testing/index.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { EMAIL_FALLBACK_TYPES, emailDocument, type EmailDocument } from './email.js';

let fixture: Awaited<ReturnType<typeof emailExamples>>;
beforeAll(async () => {
  fixture = await emailExamples();
});
const of = (type: BlockType, locale: 'nl' | 'en' = 'nl'): EmailExample =>
  fixture.examples.find((e) => e.type === type && e.locale === locale)!;

describe('an item as mail', () => {
  it('gives every block type an e-mail form or a link to the web version', () => {
    for (const type of BLOCK_TYPES)
      for (const locale of ['nl', 'en'] as const) {
        const { email } = of(type, locale);
        if (type === 'paywall') {
          expect(email.blocks, type).toEqual([]);
          continue;
        }
        expect(email.blocks.length, `${type} ${locale}`).toBeGreaterThan(0);
        const links = email.blocks.filter((b) => b.type === 'link');
        if (EMAIL_FALLBACK_TYPES.includes(type)) {
          expect(links, type).toHaveLength(email.blocks.length);
          for (const l of links) expect(l.href, type).toBe(email.webUrl);
        } else if (type !== 'video-embed') expect(links, type).toEqual([]);
      }
  });

  it('includes scheduled events, the public campaign counter and a fixed article in both locales', () => {
    expect(fixture.siteContent.nl.blocks).toMatchObject([
      {
        type: 'site-content',
        layout: 'list',
        title: 'Buurtfestival',
        date: expect.stringContaining('2020'),
        location: 'Bibliotheek',
      },
      {
        type: 'site-content',
        title: 'Behoud de bibliotheek',
        counter: { text: '3.214 van 5.000 handtekeningen', percent: 64 },
      },
      {
        type: 'site-content',
        title: 'Het rapport',
        image: expect.objectContaining({ src: expect.stringContaining('/media/') }),
      },
    ]);
    expect(fixture.siteContent.en.blocks[1]).toMatchObject({
      counter: { text: '3,214 of 5,000 signatures' },
    });
    expect(of('campaign-card').email.blocks[0]).toMatchObject({
      title: 'Behoud de bibliotheek',
      counter: { percent: 64 },
    });
  });

  it('links a video to the video itself, never to an embed', () => {
    const [video] = of('video-embed').email.blocks;
    expect(video).toMatchObject({ type: 'link', href: expect.stringMatching(/^https:\/\//) });
  });

  it('resolves images and item links to absolute public addresses', () => {
    const [image] = of('image').email.blocks;
    expect(image).toMatchObject({
      type: 'image',
      image: {
        src: expect.stringMatching(
          new RegExp(`^${EMAIL_SITE.url}/media/${fixture.imageId}/w\\d+\\.webp$`)
        ),
        alt: 'Demonstranten met spandoeken op het Malieveld',
        caption: 'Het Malieveld op zaterdag',
        credit: 'Foto: Noor Bakker',
      },
    });
    const urls = fixture.examples.flatMap((e) => Object.values(e.email.links));
    expect(urls).toContain(`${EMAIL_SITE.url}/articles/rapport`);
    expect(urls).toContain(`${EMAIL_SITE.url}/en/articles/rapport`);
  });

  it('gives a chart its image, its table as the site words it and a link to the block', () => {
    expect(of('chart').email.blocks).toEqual([
      {
        type: 'chart',
        title: 'Vijf jaar talkshows in cijfers',
        image: {
          src: expect.stringMatching(new RegExp(`^${EMAIL_SITE.url}/_mail/[0-9a-f-]{36}\\.png$`)),
          alt: 'Vijf jaar talkshows in cijfers. Bron: voorbeeldtelling van talkshows, 2021-2025',
          width: 1200,
          height: 1200,
          caption: null,
          credit: null,
        },
        table: {
          columns: ['Wat', 'Aantal'],
          rows: [
            ['Uitzendingen', '1.284'],
            ['Gasten', '3.912'],
            ['Uren spreektijd', '2.105,5'],
          ],
          numeric: [false, true],
        },
        note: null,
        source: 'Bron: voorbeeldtelling van talkshows, 2021-2025',
        link: {
          label: 'Bekijk de grafiek',
          href: `${EMAIL_SITE.url}/articles/buurtbatterij#block-chart-0`,
        },
      },
    ]);
    expect(of('chart', 'en').email.blocks[0]).toMatchObject({
      table: {
        rows: [
          ['Broadcasts', '1,284'],
          ['Guests', '3,912'],
          ['Hours of speaking time', '2,105.5'],
        ],
      },
      link: {
        label: 'View the chart',
        href: `${EMAIL_SITE.url}/en/articles/buurtbatterij#block-chart-0`,
      },
    });
  });

  it('keeps the note of a chart, and leaves out a chart without a title in the locale', async () => {
    const bars = chartExamples.find((e) => e.name === 'chart-bars')!.props;
    const uow = new MemoryUnitOfWork();
    const admin = systemPrincipal(TENANT, 'test');
    const mail = (props: Partial<ChartProps>, locale: 'nl' | 'en') =>
      uow.run(admin, (ctx) =>
        emailDocument(ctx, {
          item: { id: '00000000-0000-4000-8000-0000000c4a47', type: 'article', slug: 'tafel' },
          doc: ContentDocument.parse({
            type: 'article',
            defaultLocale: 'nl',
            locales: ['nl', 'en'],
            title: { nl: 'Aan tafel', en: 'At the table' },
            blocks: [{ id: 'grafiek', type: 'chart', version: 1, props: { ...bars, ...props } }],
          }),
          locale,
          site: EMAIL_SITE,
        })
      );
    expect((await mail({}, 'nl')).blocks[0]).toMatchObject({
      // Nobody said where an image may come from.
      image: null,
      table: {
        columns: ['Kant', 'Spreektijd in uren', 'Zetels'],
        rows: [
          ['Links', '653,2', '52'],
          ['Midden', '441,6', '38'],
          ['Rechts', '1.010,7', '60'],
        ],
        numeric: [false, true, true],
      },
      note: 'De zetels in de Tweede Kamer staan gestreept naast de spreektijd.',
      link: { href: `${EMAIL_SITE.url}/articles/tafel#block-grafiek` },
    });
    expect((await mail({ title: { nl: bars.title.nl } }, 'en')).blocks).toEqual([]);
  });

  it('takes the subject from the e-mail delivery and puts title, lead and hero on top', () => {
    const { nl, en } = fixture.header;
    expect(nl).toMatchObject({
      subject: 'Nieuws uit de Vogelwijk',
      title: 'Een buurtbatterij voor de Vogelwijk',
      lead: expect.stringContaining('veertig daken'),
      hero: { alt: 'Zonnepanelen op een rij daken' },
      webUrl: `${EMAIL_SITE.url}/articles/buurtbatterij`,
      copy: { viewInBrowser: 'Bekijk deze e-mail in je browser' },
    });
    expect(en).toMatchObject({
      subject: 'News from the Vogelwijk',
      webUrl: `${EMAIL_SITE.url}/en/articles/buurtbatterij`,
      copy: { viewInBrowser: 'View this e-mail in your browser' },
    });
  });
});

describe('mailing.email.get', () => {
  it('renders the latest revision through the renderer port with only content:read', async () => {
    const seen: EmailDocument[] = [];
    const uow = new MemoryUnitOfWork({
      emailRenderer: { render: (e) => (seen.push(e), { html: '<p>html</p>', text: 'text' }) },
    });
    const invoker = new Invoker(buildRegistry(), uow);
    const admin = systemPrincipal(TENANT, 'test');
    const created = await invoker.run(useCases.createItem, admin, {
      slug: 'concept',
      document: pageDocument({
        title: { nl: 'Concept', en: 'Draft' },
        // Unpublished and private: a preview shows it, a link to it would not resolve.
        access: { level: 'members' as const, teaser: 'lead' as const },
      }),
    });
    const out = await invoker.run(
      useCases.getEmail,
      principal({
        actor: { kind: 'operator', operatorId: '01900000-0000-7000-8000-00000000a001' },
        capabilities: ['content:read'],
      }),
      { itemId: created.item.id, locale: 'en', site: EMAIL_SITE }
    );
    expect(out).toEqual({ subject: 'Draft', html: '<p>html</p>', text: 'text' });
    expect(seen[0]).toMatchObject({ title: 'Draft', webUrl: `${EMAIL_SITE.url}/en/concept` });
  });

  it('draws a chart into the HTML only when asked, and stores nothing', async () => {
    const uow = new MemoryUnitOfWork();
    const invoker = new Invoker(buildRegistry(), uow);
    const { props } = chartExamples.find((e) => e.name === 'chart-line')!;
    const { item } = await invoker.run(useCases.createItem, systemPrincipal(TENANT, 'test'), {
      slug: 'cijfers',
      document: pageDocument({ blocks: [{ type: 'chart', version: 1, props }] }),
    });
    const image = async (drawCharts?: boolean) => {
      const { html } = await invoker.run(
        useCases.getEmail,
        principal({ capabilities: ['content:read'] }),
        { itemId: item.id, locale: 'nl', site: EMAIL_SITE, drawCharts }
      );
      return (JSON.parse(html) as EmailDocument).blocks.flatMap((b) =>
        b.type === 'chart' ? [b.image] : []
      );
    };
    expect(await image()).toEqual([null]);
    expect(await image(true)).toEqual([
      expect.objectContaining({
        src: expect.stringMatching(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/),
        alt: expect.stringContaining(props.title.nl!),
      }),
    ]);
    expect(uow.store.for(TENANT).mailImages.size).toBe(0);
  });
});
