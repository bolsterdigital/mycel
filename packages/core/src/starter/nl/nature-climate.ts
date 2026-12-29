// "Natuur en klimaat" in Dutch.

import type { TopicCopy } from '../copy.js';

export const natureClimate: TopicCopy = {
  filling: ({ petition, newsletter }) => ({
    home: {
      lead: 'Wij komen op voor groen in onze omgeving, samen met iedereen die hier woont, werkt of graag buiten is.',
      intro: `Hier lees je waar we mee bezig zijn en hoe je kunt meedoen. Tekenen kost een halve minuut${
        newsletter ? ', en met de nieuwsbrief hoor je als eerste wat er gebeurt' : ''
      }.`,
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
      {
        title: 'We zijn begonnen',
        lead: 'Onze campagne voor meer groen in de buurt is van start. Dit willen we bereiken.',
        paragraphs: [
          `De komende maanden ${
            petition
              ? 'halen we handtekeningen op en gaan we in gesprek met de gemeente'
              : 'gaan we in gesprek met de gemeente en zoeken we mensen die willen meedoen'
          }. We houden je hier op de hoogte van elke stap.`,
          'Heb je een idee of wil je meehelpen? We horen graag van je.',
        ],
      },
      {
        title: 'Drie dingen die je vandaag kunt doen',
        lead: petition
          ? 'Tekenen is een begin. Met deze drie stappen help je nog een stukje verder.'
          : 'Meedoen hoeft niet veel tijd te kosten. Met deze drie stappen help je al mee.',
        paragraphs: [threeThings(petition, newsletter)],
      },
    ],
    about: {
      lead: 'We zijn bewoners en vrijwilligers die onze omgeving groen willen houden.',
      paragraphs: [
        'We praten met de gemeente, organiseren acties en helpen anderen om in hun eigen straat te beginnen. Iedereen kan meedoen, met een uur per maand of een middag per week.',
      ],
    },
    newsletter: 'Een korte mail als er iets te melden is. Afmelden kan altijd.',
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

const LOOK_AROUND = 'En loop eens door je eigen straat: waar kan een boom of een perkje bij?';

function threeThings(petition: boolean, newsletter: boolean): string {
  if (petition)
    return `Teken de petitie. Stuur haar door naar drie mensen die ook van groen houden. ${
      newsletter
        ? 'En schrijf je in voor de nieuwsbrief, dan weet je wanneer we je nodig hebben.'
        : LOOK_AROUND
    }`;
  return newsletter
    ? `Schrijf je in voor de nieuwsbrief, dan weet je wanneer we je nodig hebben. Vertel drie mensen die ook van groen houden over onze campagne. ${LOOK_AROUND}`
    : `Vertel drie mensen die ook van groen houden over onze campagne. Zet thuis iets neer dat groeit, al is het één pot op de stoep. ${LOOK_AROUND}`;
}
