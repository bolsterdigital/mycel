// What the block conformance suite's overview reads: two published articles in the asked locale,
// the first pinned when the block pins one, and a further page when the block keeps an archive;
// for an agenda two events, the first with an end and a place, the second online; for a campaign
// index two petitions, the first open with its count, the second closed with its counter hidden
// (MY-292). Which items a
// real list returns is packages/db/src/adapter-rules.test.ts; this fixture proves only how a list
// renders. A newsletter's pieces (`stories`, ADR 042) render here too: a piece of the site as a
// published article with the example image, a piece elsewhere from its own fields. Which pieces
// a real block finds is `storiesOf` in core. In a file of its own because the suite stands at its
// size ceiling. A podcast (`podcast`) stands here for the same reason, one per example: with
// everything, for members, with long words and no cover, and without an episode.
import {
  EXAMPLE_IDS,
  exampleId,
  type BlockProps,
  type FeaturedPodcast,
  type Overview,
  type StoryCard,
} from '@mycel/core';

export function storiesFixture(props: BlockProps<'stories'>, locale: string): StoryCard[] {
  return props.stories.flatMap((s, n): StoryCard[] =>
    s.itemId
      ? [
          {
            external: false,
            title: locale === 'nl' ? `Bericht ${n + 1}` : `Post ${n + 1}`,
            summary: locale === 'nl' ? 'Een stuk van de site.' : 'A piece of the site.',
            imageId: EXAMPLE_IDS.image,
            imageAlt: null,
            href: `${locale === 'nl' ? '' : '/en'}/articles/bericht-${n + 1}`,
            restricted: false,
          },
        ]
      : [
          {
            external: true,
            title: s.title?.[locale] ?? '',
            summary: s.text?.[locale] ?? null,
            imageId: s.image?.mediaId ?? null,
            imageAlt: (!s.image?.decorative && s.image?.alt?.[locale]) || null,
            href: s.url ?? '',
            restricted: false,
          },
        ]
  );
}

export function overviewFixture(props: BlockProps<'overview'>, locale: string): Overview {
  const event = (n: number) =>
    props.source !== 'event'
      ? null
      : {
          startsAt: `2026-12-0${n}T20:00`,
          endsAt: n === 1 ? '2026-12-01T22:00' : null,
          location: n === 1 ? (locale === 'nl' ? 'Buurthuis' : 'Community centre') : null,
          onlineUrl: n === 1 ? null : 'https://example.org/live',
          timeZone: 'Europe/Amsterdam',
        };
  const campaign = (n: number) =>
    props.source !== 'campaign'
      ? null
      : {
          campaignId: exampleId(0xe200 + n),
          kind: props.campaignKind,
          phase: n === 1 ? ('open' as const) : ('closed' as const),
          // A fundraiser counts money in minor units: 37 gifts, € 1.234,50 of € 2.000.
          counter:
            n !== 1
              ? null
              : props.campaignKind === 'fundraiser'
                ? { participants: 37, raised: { amount: 123450, currency: 'EUR' }, target: 200000 }
                : { participants: 1234, raised: null, target: 2000 },
        };
  const entry = (n: number, pinned: boolean) => ({
    id: exampleId(0xe000 + n),
    type: ['article', 'edition'].includes(props.source) ? ('article' as const) : ('page' as const),
    slug: locale === 'nl' ? `bericht-${n}` : `post-${n}`,
    revisionId: exampleId(0xe100 + n),
    date: `2026-11-0${n}T10:00:00.000Z`,
    title: locale === 'nl' ? `Bericht ${n}` : `Post ${n}`,
    summary: locale === 'nl' ? `Samenvatting ${n}.` : `Summary ${n}.`,
    // An opening's recent stories carry an image too; the third has none, as a real one may.
    imageId: n === 1 || (props.layout === 'opening' && n > 3) ? EXAMPLE_IDS.image : null,
    event: event(n),
    // The first article stands in a section, which its card names; the second in none.
    ...(n === 1 && props.source === 'article' && props.layout !== 'opening'
      ? { section: locale === 'nl' ? 'Stad' : 'City' }
      : {}),
    ...(props.source === 'vacancy'
      ? {
          vacancy: {
            employer: 'Otterdam',
            location: 'Rotterdam',
            hours: { min: 20, max: 32 },
            closesOn:
              props.vacancyState === 'closed' ? '2001-01-04' : n === 1 ? '2027-01-04' : undefined,
          },
        }
      : {}),
    ...(n === 1 && props.layout === 'opening'
      ? {
          leadStory: {
            section: locale === 'nl' ? 'Stad' : 'City',
            alt: locale === 'nl' ? 'Een plein' : 'A square',
          },
        }
      : {}),
    pinned,
    // The second is for members (an agenda leaves those out): the card names it.
    restricted:
      n === 2 &&
      props.source !== 'vacancy' &&
      props.source !== 'event' &&
      props.source !== 'campaign',
    campaign: campaign(n),
  });
  if (props.layout === 'opening') {
    return {
      entries: [entry(1, true), entry(5, false), entry(4, false), entry(3, false), entry(2, false)],
      older: false,
    };
  }
  return { entries: [entry(1, props.pinned.length > 0), entry(2, false)], older: props.archive };
}

const LONG_SHOW = 'Gesprekken aan de waterkant over woningbouwplannen en wie er blijft wonen';
const LONG_EPISODE =
  'Hoe een verdwaalde otter de gemeenteraad haalde en waarom de vergunningaanvraag daarna bleef liggen';

export function podcastFixture(podcastId: string, locale: string): FeaturedPodcast | null {
  const show = [
    EXAMPLE_IDS.podcast,
    EXAMPLE_IDS.podcastMembers,
    EXAMPLE_IDS.podcastLong,
    EXAMPLE_IDS.podcastEmpty,
  ].findIndex((id) => id === podcastId);
  if (show < 0) return null;
  const nl = locale === 'nl';
  const long = podcastId === EXAMPLE_IDS.podcastLong && nl;
  const restricted = podcastId === EXAMPLE_IDS.podcastMembers;
  return {
    slug: `show-${show + 1}`,
    title: long ? LONG_SHOW : nl ? 'Langs de rivier' : 'Along the river',
    description: nl
      ? 'Elke twee weken een gesprek aan het water.'
      : 'A conversation by the water every two weeks.',
    imageId: podcastId === EXAMPLE_IDS.podcastLong ? null : EXAMPLE_IDS.portrait,
    episode:
      podcastId === EXAMPLE_IDS.podcastEmpty
        ? null
        : {
            card: {
              id: exampleId(0xb0e0 + show),
              type: 'article',
              slug: nl ? `aflevering-${show + 1}` : `episode-${show + 1}`,
              revisionId: exampleId(0xb0f0 + show),
              date: '2027-01-01T10:00:00.000Z',
              title: long ? LONG_EPISODE : nl ? 'De otter op bezoek' : 'The otter comes to visit',
              summary: null,
              imageId: null,
              event: null,
              pinned: false,
              restricted,
              campaign: null,
            },
            ...(restricted ? {} : { season: 2 }),
            number: 12,
            seconds: restricted ? null : 2040,
            playable: !restricted,
          },
  };
}

/** What the suite's resolver reads for the blocks that show lists: how they render, not which items they hold. */
export const LIST_FIXTURES = {
  overview: async (props: BlockProps<'overview'>, locale: string) => overviewFixture(props, locale),
  stories: async (props: BlockProps<'stories'>, locale: string) => storiesFixture(props, locale),
  podcast: async (podcastId: string, locale: string) => podcastFixture(podcastId, locale),
};
