// "Wonen en buurt" in Dutch.

import type { TopicCopy } from '../copy.js';
import { JOIN, NEWSLETTER, intro, started, threeThings } from './shared.js';

export const housingNeighbourhood: TopicCopy = {
  filling: (parts) => ({
    home: {
      lead: 'Wij zetten ons in voor betaalbare huizen en een buurt waar mensen elkaar kennen, samen met iedereen die hier woont of wil wonen.',
      intro: intro(parts),
    },
    petition: {
      title: 'Betaalbare huizen in onze buurt',
      lead: 'Wie hier opgroeide, moet hier ook kunnen blijven wonen. Teken mee voor huizen die je met een gewoon inkomen kunt betalen.',
      paragraphs: [
        'Een buurt leeft als er van alles door elkaar woont: jong en oud, gezinnen en mensen alleen. Maar wie nu een betaalbaar huis zoekt, moet vaak lang wachten of ergens anders heen.',
        'Dat kan anders. Als genoeg mensen laten zien wat hier nodig is, telt dat mee bij elk nieuw plan.',
      ],
      ask: 'Wij vragen de gemeente',
      demands: [
        'bij elk bouwplan ook betaalbare huizen te laten bouwen;',
        'iets te doen aan huizen die lang leegstaan;',
        'bewoners mee te laten praten voordat een plan vastligt.',
      ],
    },
    news: [
      started(parts, {
        lead: 'Onze campagne voor betaalbare huizen in de buurt is van start.',
        whom: 'de gemeente',
      }),
      threeThings(parts, {
        who: 'hier ook willen blijven wonen',
        small: 'Hang een poster voor je raam, al maak je hem zelf.',
        last: 'En maak eens een praatje met de buren: wat missen zij in de buurt?',
      }),
    ],
    about: {
      lead: 'We zijn huurders, kopers en woningzoekenden die samen opkomen voor onze buurt.',
      paragraphs: [
        `We praten met de gemeente en met verhuurders, organiseren bijeenkomsten en helpen buren die vastlopen met hun huis of hun huur. ${JOIN}`,
      ],
    },
    newsletter: NEWSLETTER,
    footer: 'Samen voor een buurt waar je kunt blijven wonen.',
  }),
  photos: {
    street: {
      filename: 'straat.avif',
      alt: 'Een stoep in de zon, met fietsen, bomen en bakstenen huizen',
    },
    cranes: {
      filename: 'bouwkranen.avif',
      alt: 'Gele bouwkranen boven een gebouw in aanbouw, onder een blauwe lucht',
    },
    bicycle: {
      filename: 'fiets.avif',
      alt: 'Een rode fiets tegen een bakstenen gevel, tussen de stokrozen',
    },
    gables: {
      filename: 'gevels.avif',
      alt: 'Een rij oude huizen, elk met een andere gevel, onder rode en zwarte daken',
    },
  },
};
