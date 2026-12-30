// The starter pack in Dutch.

import type { StarterCopy } from '../copy.js';
import { careWelfare } from './care-welfare.js';
import { equalRights } from './equal-rights.js';
import { housingNeighbourhood } from './housing-neighbourhood.js';
import { natureClimate } from './nature-climate.js';
import { other } from './other.js';

export const nl: StarterCopy = {
  slugs: {
    petition: 'petitie',
    news: 'nieuws',
    about: 'over-ons',
    howTo: 'zo-maak-je-deze-site-van-jullie',
    firstArticle: 'nieuwsbericht-1',
    secondArticle: 'nieuwsbericht-2',
  },
  menus: { main: 'Hoofdmenu', action: 'Actie' },
  sign: 'Teken de petitie',
  news: 'Nieuws',
  about: 'Over ons',
  people: {
    board: {
      heading: 'Ons bestuur',
      text: 'Ons bestuur bestaat uit vrijwilligers. Het komt elke maand bij elkaar en vertelt één keer per jaar aan alle leden wat er is gedaan en wat het heeft gekost.',
    },
    newsroom: {
      heading: 'Onze redactie',
      text: 'Onze redactie kiest zelf waar ze over schrijft. Wie ons steunt, bepaalt niet wat er in een stuk komt te staan. Zie je een fout? Laat het weten, dan zetten we het recht.',
    },
    team: {
      heading: 'Ons team',
      text: 'We verdelen het werk. De een houdt contact met mensen die willen meedoen, de ander schrijft of regelt wat er praktisch nodig is.',
    },
  },
  newsletter: { form: 'Nieuwsbrief', heading: 'Blijf op de hoogte' },
  start: 'Aan de slag',
  howTo: ({ petition, replaces }) => ({
    title: 'Zo maak je deze site van jullie',
    lead: 'Wat je hier ziet, zijn voorbeelden. Dit is de snelste weg naar een site met jullie eigen verhaal.',
    paragraphs: [
      `Begin met jullie logo en kleuren; dan voelt de site meteen als die van jullie. ${
        petition
          ? 'Open daarna de petitie en vervang de tekst. Teken hem zelf een keer, dan zie je wat een ondertekenaar krijgt.'
          : 'Open daarna de voorpagina en zet er jullie eigen verhaal neer.'
      }`,
      'Alles wat een voorbeeld is, draagt in het beheer het label Voorbeeld. Dat label verdwijnt zodra je iets aanpast. Wat je niet gebruikt, ruim je in één keer op.',
      ...(replaces
        ? [
            "Komt deze site in de plaats van een andere? Maak dan een lijst van de oude adressen die mensen gebruiken en laat ze doorverwijzen naar de nieuwe pagina's. Anders lopen links en zoekresultaten dood.",
          ]
        : []),
    ],
  }),
  topics: {
    nature_climate: natureClimate,
    housing_neighbourhood: housingNeighbourhood,
    care_welfare: careWelfare,
    equal_rights: equalRights,
    other,
  },
};
