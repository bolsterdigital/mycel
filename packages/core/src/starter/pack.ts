// The campaign pack as a site definition: which pages, menus and forms a new site starts with, and
// where each word and photo goes. It is built for the parts the site asked for, so a site without a
// petition has no button to one, no link that leads nowhere and no sentence about signing.
// The home page opens with the petition. Without one it opens with what the organisation is, and
// goes straight on to its news and the signup.
// Rejected: placing everything and leaving parts out of the menu (the pages would still be public,
// and someone has to find and delete them), and a pack per combination of parts.

import { UseCaseError } from '../errors.js';
import { PEOPLE_OF, starterCopy } from './copy.js';
import type { StarterArticle } from './filling.js';
import { starterParts, type StarterInput } from './model.js';
import { block, heading, p, text, ul } from './rich.js';
import type { ItemDef, SiteDefinition, SiteRefs } from './runner.js';
import { TOPIC_LOOKS } from './topics/index.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** A campaign that starts small; a hoster's smallest plan holds about as many supporters. */
const GOAL = 250;

/** The label of a menu's title in the footer is shorter than an organisation's name may be. */
const FOOTER_TITLE_MAX = 120;

const refuse = (path: string, message: string) =>
  new UseCaseError('invalid_input', message, [{ path, message }]);

/** What fills the pack, or a refusal that names what there are no examples for. */
function contentFor({ locale, topic, goals, texts }: StarterInput) {
  const copy = starterCopy(locale);
  if (!copy) throw refuse('locale', `there are no examples in "${locale}" yet`);
  const words = copy.topics[topic];
  const look = TOPIC_LOOKS[topic];
  if (!words || !look) throw refuse('topic', `there are no examples about "${topic}" yet`);
  const parts = starterParts(goals);
  return { copy, look, parts, photos: words.photos, filling: texts ?? words.filling(parts) };
}

/** The pack for `input`, dated from `now`: the newest article is today's. */
export function campaignPack(input: StarterInput, now: Date): SiteDefinition {
  const { locale, name } = input;
  const { copy, look, parts, photos, filling } = contentFor(input);
  const languages = { defaultLocale: locale, locales: [locale] };
  const l = <T>(value: T) => ({ [locale]: value });
  const prose = (paragraphs: string[]) => text(l(paragraphs.map((s) => p(s))));
  const opensWith = (refs: SiteRefs, photo: string) => ({
    heroImageId: refs.media(photo),
    heroAlt: l(photos[photo]!.alt),
  });
  const article = (
    key: string,
    slug: string,
    { title, lead, paragraphs }: StarterArticle,
    photo: string,
    daysAgo: number
  ): ItemDef => ({
    key,
    slug,
    publishedAt: new Date(now.getTime() - daysAgo * DAY_MS).toISOString(),
    document: (refs) => ({
      ...languages,
      type: 'article',
      title: l(title),
      lead: l(lead),
      ...opensWith(refs, photo),
      authorIds: [],
      sectionId: null,
      tags: [],
      blocks: [prose(paragraphs)],
    }),
  });

  const { petition, about, news } = filling;
  const people = copy.people[input.organisation ? PEOPLE_OF[input.organisation] : 'team'];
  const howTo = copy.howTo({
    petition: parts.petition,
    replaces: input.website_plan === 'replace',
  });

  const petitionPage: ItemDef = {
    key: 'petition',
    slug: copy.slugs.petition,
    document: (refs) => ({
      ...languages,
      type: 'page',
      title: l(petition.title),
      lead: l(petition.lead),
      ...opensWith(refs, look.opens.petition),
      blocks: [
        prose(petition.paragraphs),
        heading(l(petition.ask)),
        text(l([ul(...petition.demands)])),
      ],
    }),
  };
  const home: ItemDef = {
    key: 'home',
    slug: 'index',
    document: (refs) => ({
      ...languages,
      type: 'page',
      title: l(name),
      lead: l(parts.petition ? filling.home.lead : about.lead),
      ...opensWith(refs, look.opens.home),
      presentation: {
        header: 'split',
        layout: 'frame',
        ...(parts.petition && {
          action: {
            label: l(copy.sign),
            target: { kind: 'item', itemId: refs.item('petition') },
          },
        }),
      },
      blocks: [
        ...(parts.petition
          ? [
              prose([filling.home.intro]),
              block('campaign-card', {
                campaignId: refs.campaign('petition'),
                variant: 'full',
                width: 'wide',
              }),
            ]
          : []),
        ...(parts.news
          ? [heading(l(copy.news)), block('overview', { limit: '3' })]
          : [
              heading(l(copy.start)),
              block('overview', { source: 'selection', pinned: [{ itemId: refs.item('how-to') }] }),
            ]),
        ...(parts.newsletter
          ? [
              heading(l(copy.newsletter.heading)),
              prose([filling.newsletter]),
              block('signup-form', { formId: refs.form('newsletter') }),
            ]
          : []),
      ],
    }),
  };
  const newsPage: ItemDef = {
    key: 'news',
    slug: copy.slugs.news,
    document: () => ({
      ...languages,
      type: 'page',
      title: l(copy.news),
      presentation: { layout: 'frame' },
      blocks: [block('overview', { limit: '12', archive: true })],
    }),
  };
  const aboutPage: ItemDef = {
    key: 'about',
    slug: copy.slugs.about,
    document: (refs) => ({
      ...languages,
      type: 'page',
      title: l(copy.about),
      lead: l(about.lead),
      ...opensWith(refs, look.opens.about),
      blocks: [prose(about.paragraphs), heading(l(people.heading)), prose([people.text])],
    }),
  };

  return {
    ...languages,
    theme: look.theme,
    footerText: l(filling.footer),
    media: Object.entries(look.photos).map(([key, { photographer, source, focal }]) => ({
      key,
      filename: photos[key]!.filename,
      contentType: 'image/avif',
      editorial: { credit: { work: null, photographer }, source, licence: { code: 'cc0' }, focal },
    })),
    people: [],
    groups: [],
    sections: [],
    tiers: [],
    patterns: [],
    forms: [
      ...(parts.petition
        ? [{ key: 'petition', kind: 'petition' as const, name: l(petition.title) }]
        : []),
      ...(parts.newsletter
        ? [{ key: 'newsletter', kind: 'signup' as const, name: l(copy.newsletter.form) }]
        : []),
    ],
    items: [
      ...(parts.petition ? [petitionPage] : []),
      home,
      ...(parts.news ? [newsPage] : []),
      aboutPage,
      article('how-to', copy.slugs.howTo, howTo, look.opens.howTo, 2),
      ...(parts.news
        ? [
            article('second', copy.slugs.secondArticle, news[1], look.opens.news[1], 1),
            article('first', copy.slugs.firstArticle, news[0], look.opens.news[0], 0),
          ]
        : []),
    ],
    campaigns: parts.petition
      ? [
          {
            key: 'petition',
            kind: 'petition',
            landing: 'petition',
            form: 'petition',
            goal: { target: GOAL, milestones: [] },
          },
        ]
      : [],
    navigation: (refs) => {
      const link = (id: string) => ({
        id,
        kind: 'link' as const,
        target: { kind: 'content' as const, itemId: refs.item(id) },
      });
      const main = [...(parts.news ? [link('news')] : []), link('about')];
      return {
        menus: [
          { id: 'main', name: copy.menus.main, nodes: main },
          ...(parts.petition
            ? [
                {
                  id: 'action',
                  name: copy.menus.action,
                  nodes: [{ ...link('petition'), label: l(copy.sign) }],
                },
              ]
            : []),
        ],
        placements: {
          main: { menuId: 'main', bar: main.map((node) => node.id) },
          actions: parts.petition ? { menuId: 'action' } : null,
          footer: [{ menuId: 'main', title: l(name.slice(0, FOOTER_TITLE_MAX).trim()) }],
          legal: null,
        },
      };
    },
  };
}
