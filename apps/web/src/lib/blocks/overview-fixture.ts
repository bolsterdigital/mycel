// What the block conformance suite's overview reads: two published articles in the asked locale,
// the first pinned when the block pins one, and a further page when the block keeps an archive;
// for an agenda two events, the first with an end and a place, the second online; for a campaign
// index two petitions, the first open with its count, the second closed with its counter hidden
// (MY-292). Which items a
// real list returns is packages/db/src/adapter-rules.test.ts; this fixture proves only how a list
// renders. In a file of its own because the suite stands at its size ceiling.
import { EXAMPLE_IDS, exampleId, type BlockProps, type Overview } from '@mycel/core';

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
    type: props.source === 'article' ? ('article' as const) : ('page' as const),
    slug: locale === 'nl' ? `bericht-${n}` : `post-${n}`,
    revisionId: exampleId(0xe100 + n),
    date: `2026-11-0${n}T10:00:00.000Z`,
    title: locale === 'nl' ? `Bericht ${n}` : `Post ${n}`,
    summary: locale === 'nl' ? `Samenvatting ${n}.` : `Summary ${n}.`,
    imageId: n === 1 ? EXAMPLE_IDS.image : null,
    event: event(n),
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
      entries: [entry(1, true), entry(4, false), entry(3, false), entry(2, false)],
      older: false,
    };
  }
  return { entries: [entry(1, props.pinned.length > 0), entry(2, false)], older: props.archive };
}
