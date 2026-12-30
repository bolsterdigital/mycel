// What a Dutch example says whatever its topic is: how somebody joins in. Once, so that a better
// sentence is better on every site; a topic adds only the words that are about its subject.

import type { StarterArticle } from '../filling.js';
import type { StarterParts } from '../model.js';

export const NEWSLETTER = 'Een korte mail als er iets te melden is. Afmelden kan altijd.';

/** The end of the about page. */
export const JOIN = 'Iedereen kan meedoen, met een uur per maand of een middag per week.';

/** Above the petition on the home page. */
export const intro = ({ newsletter }: StarterParts): string =>
  `Hier lees je waar we mee bezig zijn en hoe je kunt meedoen. Tekenen kost een halve minuut${
    newsletter ? ', en met de nieuwsbrief hoor je als eerste wat er gebeurt' : ''
  }.`;

/** The first news: `lead` says what the campaign is for, `whom` whom it has to convince. */
export const started = (
  { petition }: StarterParts,
  { lead, whom }: { lead: string; whom: string }
): StarterArticle => ({
  title: 'We zijn begonnen',
  lead: `${lead} Dit willen we bereiken.`,
  paragraphs: [
    `De komende maanden ${
      petition
        ? `halen we handtekeningen op en gaan we in gesprek met ${whom}`
        : `gaan we in gesprek met ${whom} en zoeken we mensen die willen meedoen`
    }. We houden je hier op de hoogte van elke stap.`,
    'Heb je een idee of wil je meehelpen? We horen graag van je.',
  ],
});

/**
 * The second news. Signing and subscribing come first where the site has them; what is left of the
 * three is something a reader can do without this site.
 */
export function threeThings(
  { petition, newsletter }: StarterParts,
  { who, small, last }: Record<'who' | 'small' | 'last', string>
): StarterArticle {
  const subscribe = 'chrijf je in voor de nieuwsbrief, dan weet je wanneer we je nodig hebben.';
  const tell = `Vertel drie mensen die ${who} over onze campagne.`;
  return {
    title: 'Drie dingen die je vandaag kunt doen',
    lead: petition
      ? 'Tekenen is een begin. Met deze drie stappen help je nog een stukje verder.'
      : 'Meedoen hoeft niet veel tijd te kosten. Met deze drie stappen help je al mee.',
    paragraphs: [
      petition
        ? `Teken de petitie. Stuur hem door naar drie mensen die ${who}. ${newsletter ? `En s${subscribe}` : last}`
        : newsletter
          ? `S${subscribe} ${tell} ${last}`
          : `${tell} ${small} ${last}`,
    ],
  };
}
