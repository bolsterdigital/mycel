// The demo article's research blocks, out of demo-content.ts, which stands at its size ceiling:
// the sound of the salt meter, the timeline of the study and its figure as a chart.
import type { z } from 'zod';
import { BLOCK_DEFINITIONS } from '../../content/block-types.js';
import type { useCases } from '../../use-cases.js';

type BlockIn = z.input<typeof useCases.createItem.input>['document']['blocks'][number];

/** The transcript says what the sound in `demo-sound.ts` does: nobody speaks in it. */
export function articleSound(sound: string): BlockIn {
  return {
    type: 'audio',
    version: BLOCK_DEFINITIONS.audio.version,
    props: {
      title: { nl: 'Zo klinkt de zoutmeter', en: 'What the salt meter sounds like' },
      fileId: sound,
      transcript: {
        nl: 'Drie korte piepjes, één voor elke meting. Daarna één hogere toon: de meter is klaar en de uitslag staat op het scherm. Er wordt niet gesproken.',
        en: 'Three short beeps, one for each measurement. Then one higher tone: the meter is done and the result is on the screen. Nobody speaks.',
      },
    },
  };
}

/** How the research went, oldest first: the order a reader follows it in. */
export function articleTimeline(): BlockIn {
  return {
    type: 'timeline',
    version: BLOCK_DEFINITIONS.timeline.version,
    props: {
      title: { nl: 'Zo verliep het onderzoek', en: 'How the research went' },
      order: 'oldest',
      events: [
        {
          date: '2026-09-07',
          title: { nl: 'Zakken gekocht', en: 'Bags bought' },
          body: {
            nl: 'We kochten 48 zakken pepernoten bij supermarkten en bakkers.',
            en: 'We bought 48 bags of pepernoten at supermarkets and bakeries.',
          },
        },
        {
          date: '2026-09-28',
          title: { nl: 'Metingen afgerond', en: 'Measurements finished' },
        },
        {
          date: '2026-10-12',
          title: { nl: 'Merken om een reactie gevraagd', en: 'Brands asked to respond' },
        },
      ],
    },
  };
}

/**
 * What the bags held, per kind of shop: the article's one figure as a chart, with the table as its
 * text alternative. Invented figures, as everything in this article.
 */
export function articleChart(): BlockIn {
  const shop = (nl: string, en: string, salt: number, advice: number) => [{ nl, en }, salt, advice];
  return {
    type: 'chart',
    version: BLOCK_DEFINITIONS.chart.version,
    props: {
      chart: 'bars',
      title: {
        nl: 'Bij de bakker het minste zout, in het huismerk het meeste',
        en: 'The least salt at the baker, the most in the store brand',
      },
      table: {
        columns: [
          { nl: 'Soort winkel', en: 'Kind of shop' },
          { nl: 'Gram zout per 100 gram', en: 'Grams of salt per 100 grams' },
          { nl: 'Advies', en: 'Advice' },
        ],
        rows: [
          shop('Huismerk', 'Store brand', 1.4, 0.8),
          shop('A-merk', 'Name brand', 1.1, 0.8),
          shop('Bakker', 'Baker', 0.7, 0.8),
        ],
      },
      note: {
        nl: 'Gemiddelde van 48 zakken; het advies is wat een schoolkind met een handvol binnenkrijgt.',
        en: 'Average of 48 bags; the advice is what a schoolchild takes in with a handful.',
      },
      source: {
        nl: 'Bron: eigen metingen, september 2026',
        en: 'Source: own measurements, September 2026',
      },
    },
  };
}
