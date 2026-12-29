// "Natuur en klimaat" in Dutch.

import type { TopicCopy } from '../copy.js';
import { JOIN, NEWSLETTER, intro, started, threeThings } from './shared.js';

export const natureClimate: TopicCopy = {
  filling: (parts) => ({
    home: {
      lead: 'Wij komen op voor groen in onze omgeving, samen met iedereen die hier woont, werkt of graag buiten is.',
      intro: intro(parts),
    },
    petition: {
      title: 'Meer groen in de buurt',
      lead: 'Bomen en planten maken een straat koeler, gezonder en mooier. Teken mee voor een buurt waar groen de ruimte krijgt.',
      paragraphs: [
        'Een boom geeft schaduw op warme dagen, houdt regenwater vast en is een thuis voor vogels en insecten. Toch is groen vaak het eerste dat wijkt als er ergens plaats nodig is.',
        'Dat kan anders. Als genoeg mensen laten zien dat ze om groen geven, telt het vanaf het begin mee.',
      ],
      ask: 'Wij vragen de gemeente',
      demands: [
        'bestaande bomen te behouden waar dat kan;',
        'voor elke boom die verdwijnt een nieuwe te planten in dezelfde buurt;',
        'bewoners vroeg te betrekken bij plannen voor het groen.',
      ],
    },
    news: [
      started(parts, {
        lead: 'Onze campagne voor meer groen in de buurt is van start.',
        whom: 'de gemeente',
      }),
      threeThings(parts, {
        who: 'ook van groen houden',
        small: 'Zet thuis iets neer dat groeit, al is het één pot op de stoep.',
        last: 'En loop eens door je eigen straat: waar kan een boom of een perkje bij?',
      }),
    ],
    about: {
      lead: 'We zijn bewoners en vrijwilligers die onze omgeving groen willen houden.',
      paragraphs: [
        `We praten met de gemeente, organiseren acties en helpen anderen om in hun eigen straat te beginnen. ${JOIN}`,
      ],
    },
    newsletter: NEWSLETTER,
    footer: 'Samen voor een groene buurt.',
  }),
  photos: {
    park: {
      filename: 'stadspark.avif',
      alt: 'Een pad door een stadspark, met grote bomen en ronde banken eromheen',
    },
    planes: {
      filename: 'bomenrij.avif',
      alt: 'Een rij platanen langs een wandelpad aan het water',
    },
    willow: {
      filename: 'wilg.avif',
      alt: 'Een wilg aan de oever van een vijver in laag herfstlicht',
    },
    stump: {
      filename: 'boomstronk.avif',
      alt: 'Een afgezaagde boomstronk waarop iemand met witte verf "Why" schreef',
    },
  },
};
