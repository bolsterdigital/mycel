// "Zorg en welzijn" in Dutch.

import type { TopicCopy } from '../copy.js';
import { JOIN, NEWSLETTER, intro, started, threeThings } from './shared.js';

export const careWelfare: TopicCopy = {
  filling: (parts) => ({
    home: {
      lead: 'Wij willen dat iedereen op tijd zorg krijgt, en dat wie voor een ander zorgt er niet alleen voor staat.',
      intro: intro(parts),
    },
    petition: {
      title: 'Goede zorg dicht bij huis',
      lead: 'Een praatje, een kop thee, hulp die op tijd komt: goede zorg begint dicht bij huis. Teken mee, zodat die zorg er blijft.',
      paragraphs: [
        'Vroeg of laat heeft iedereen zorg nodig, of iemand in je familie. Dan wil je weten waar je terechtkunt, en niet van het ene loket naar het andere worden gestuurd.',
        'Ook wie voor een ander zorgt, heeft soms hulp nodig. Als genoeg mensen laten zien hoe belangrijk dat is, krijgt het een plek in de plannen.',
      ],
      ask: 'Wij vragen de gemeente',
      demands: [
        'één plek in de buurt te maken waar je met elke vraag over zorg terechtkunt;',
        'mantelzorgers te helpen voordat het ze te veel wordt;',
        'buurthuizen open te houden, ook in de avond en in het weekend.',
      ],
    },
    news: [
      started(parts, {
        lead: 'Onze campagne voor goede zorg dicht bij huis is van start.',
        whom: 'de gemeente',
      }),
      threeThings(parts, {
        who: 'ook weleens voor een ander zorgen',
        small: 'Vraag iemand in je straat of je een boodschap kunt meenemen.',
        last: 'En bel iemand die je al een tijd niet hebt gesproken.',
      }),
    ],
    about: {
      lead: 'We zijn mantelzorgers, vrijwilligers en mensen die zelf zorg krijgen. Samen komen we op voor zorg waar je op kunt rekenen.',
      paragraphs: [
        `We praten met de gemeente en met zorgverleners, brengen mensen bij elkaar en helpen elkaar de weg te vinden. ${JOIN}`,
      ],
    },
    newsletter: NEWSLETTER,
    footer: 'Samen zorgen we voor elkaar.',
  }),
  photos: {
    tea: { filename: 'thee.avif', alt: 'Een kop thee op een schotel' },
    bed: {
      filename: 'ziekenhuisbed.avif',
      alt: 'Een opgemaakt ziekenhuisbed met een vaas bloemen ernaast',
    },
    trolley: {
      filename: 'boodschappen.avif',
      alt: 'Iemand met een wandelstok en een boodschappenkar loopt door een smalle straat',
    },
    bridge: {
      filename: 'brug.avif',
      alt: 'Iemand loopt met een kind en een kinderwagen over een brug, in de lage zon',
    },
  },
};
