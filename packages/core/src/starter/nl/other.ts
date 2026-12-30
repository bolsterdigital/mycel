// Any other subject, in Dutch: having a say in what concerns you, which every organisation asks for.

import type { TopicCopy } from '../copy.js';
import { JOIN, NEWSLETTER, intro, started, threeThings } from './shared.js';

export const other: TopicCopy = {
  filling: (parts) => ({
    home: {
      lead: 'Wij brengen mensen bij elkaar die samen iets willen veranderen. Doe mee, ook als je maar een uurtje hebt.',
      intro: intro(parts),
    },
    petition: {
      title: 'Beslis niet zonder ons',
      lead: 'Wie met een plan te maken krijgt, hoort erover mee te praten. Teken mee, zodat onze stem vanaf het begin meetelt.',
      paragraphs: [
        'Een plan wordt beter als de mensen om wie het gaat er vroeg bij zijn. Zij weten wat werkt, wat er misgaat en wat er ontbreekt.',
        'Nu horen we het vaak pas als alles al vastligt. Dat kan anders, als genoeg mensen erom vragen.',
      ],
      ask: 'Wij vragen iedereen die beslist',
      demands: [
        'ons te betrekken voordat er een besluit valt;',
        'in gewone taal uit te leggen wat er verandert;',
        'te laten zien wat er met onze inbreng is gebeurd.',
      ],
    },
    news: [
      started(parts, {
        lead: 'Onze campagne is van start.',
        whom: 'de mensen die beslissen',
      }),
      threeThings(parts, {
        who: 'dit ook belangrijk vinden',
        small: 'Schrijf op wat jij als eerste zou veranderen.',
        last: 'En vraag eens rond: wat zouden anderen graag anders zien?',
      }),
    ],
    about: {
      lead: 'We zijn een groep mensen die samen iets in beweging wil brengen.',
      paragraphs: [
        `We praten met de mensen die beslissen, organiseren bijeenkomsten en zorgen dat iedereen weet wat er speelt. ${JOIN}`,
      ],
    },
    newsletter: NEWSLETTER,
    footer: 'Samen krijgen we het voor elkaar.',
  }),
  photos: {
    audience: {
      filename: 'publiek.avif',
      alt: 'Publiek in een zaal, van achteren gezien, luistert naar een spreker',
    },
    shadows: { filename: 'schaduwen.avif', alt: 'De schaduwen van vier mensen naast elkaar' },
    chairs: {
      filename: 'stoelen.avif',
      alt: 'Vier oude stoelen naast elkaar tegen een muur, met bloempotten erop',
    },
    pencils: {
      filename: 'potloden.avif',
      alt: 'Potloden, paperclips en een liniaal door elkaar op een wit vlak',
    },
  },
};
