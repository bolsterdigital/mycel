// The demo page's two rows, one with an image and one without, following each other: a row is text
// itself, so it counts as the paragraph that otherwise stands between two custom blocks. In a file
// of its own because demo-content.ts stands at its size ceiling. Rejected: the registry's examples,
// whose ids resolve to nothing on a page a visitor reads.
import { block, p, rich, type L } from '../../starter/rich.js';

export const pageRows = (mediaId: string, alt: L) => [
  block('row', {
    title: { nl: 'Drie keer meten', en: 'Measuring three times' },
    body: rich({
      nl: [
        p(
          'Samen met de vrijwilligers gaan we langs bij bakkers en scholen. Van elke zak nemen twee mensen los van elkaar een monster, en bij twijfel nog een derde.'
        ),
      ],
      en: [
        p(
          'Together with our volunteers, we visit bakers and schools. Two people each take a sample of every bag, and a third if there is any doubt.'
        ),
      ],
    }),
    image: { mediaId, decorative: false, alt },
  }),
  block('row', {
    title: { nl: 'Wat we ermee doen', en: 'What we do with it' },
    body: rich({
      nl: [p('De uitslag gaat eerst naar de bakker. Pas daarna zetten we hem op de site.')],
      en: [p('The result goes to the baker first. Only then do we put it on the site.')],
    }),
    actions: [
      {
        label: { nl: 'Bekijk alle metingen', en: 'See every measurement' },
        target: { kind: 'url', url: 'https://example.org/gezonde-trommel/data' },
      },
    ],
  }),
];
