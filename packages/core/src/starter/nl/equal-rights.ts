// "Gelijke rechten" in Dutch.

import type { TopicCopy } from '../copy.js';
import { JOIN, NEWSLETTER, intro, started, threeThings } from './shared.js';

export const equalRights: TopicCopy = {
  filling: (parts) => ({
    home: {
      lead: 'Wij komen op voor gelijke rechten en gelijke kansen, wie je ook bent, waar je ook vandaan komt en van wie je ook houdt.',
      intro: intro(parts),
    },
    petition: {
      title: 'Iedereen telt mee',
      lead: 'Overal naar binnen kunnen, eerlijk behandeld worden, jezelf zijn op straat: dat hoort voor iedereen gewoon te zijn. Teken mee.',
      paragraphs: [
        'In de wet zijn we gelijk, maar in het dagelijks leven merkt niet iedereen dat. De een wordt afgewezen om een achternaam, de ander komt een gebouw niet in omdat er alleen een trap is.',
        'Dat kan anders. Als genoeg mensen laten zien dat ze dit belangrijk vinden, komt het boven aan de lijst.',
      ],
      ask: 'Wij vragen de gemeente',
      demands: [
        'elk openbaar gebouw voor iedereen toegankelijk te maken;',
        'elke melding van discriminatie serieus te nemen;',
        'de mensen over wie het gaat mee te laten beslissen.',
      ],
    },
    news: [
      started(parts, {
        lead: 'Onze campagne voor gelijke rechten is van start.',
        whom: 'de gemeente',
      }),
      threeThings(parts, {
        who: 'dit ook belangrijk vinden',
        small: 'Vraag iemand in je omgeving eens waar die tegenaan loopt.',
        last: 'En zeg er iets van als iemand oneerlijk wordt behandeld.',
      }),
    ],
    about: {
      lead: 'We zijn mensen met verschillende achtergronden en hetzelfde doel: gelijke rechten, ook in het dagelijks leven.',
      paragraphs: [
        `We praten met de gemeente, organiseren bijeenkomsten en laten horen wat er beter kan. ${JOIN}`,
      ],
    },
    newsletter: NEWSLETTER,
    footer: 'Gelijke rechten, voor iedereen.',
  }),
  photos: {
    handprints: {
      filename: 'handafdrukken.avif',
      alt: 'Een wit doek vol handafdrukken in allerlei kleuren, waar iemand er nog een bij zet',
    },
    hands: { filename: 'hand-in-hand.avif', alt: 'Twee mensen, van achteren gezien, hand in hand' },
    crossing: {
      filename: 'oversteekplaats.avif',
      alt: 'Een zebrapad dat zonder drempel overgaat in de stoep',
    },
    flags: { filename: 'regenboogvlaggen.avif', alt: 'Regenboogvlaggen in de wind, in een stad' },
  },
};
