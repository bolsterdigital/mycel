// A row: a title and a text beside an image, or the title beside its text when there is no image.
// Closed: a title, a text, at most one button and at most one image, and nothing that
// says where they stand. The page decides that: side by side across the frame of a page in the
// frame layout, under each other in the reading column (docs/architecture/content-layout.md
// § Rows). Leaving the image out is the only choice, so an editor fills in content and the row is
// right by itself.
//
// Rejected: a free block of columns (child blocks, which ADR 013 rule 2 leaves out, and an outcome
// nobody can foresee on a phone), a side, a ratio or an alignment to choose (each one a row that
// can look wrong), and a second image or button, for which `gallery` and `cards` exist.
import { z } from 'zod';
import { localized } from '../../i18n/locale.js';
import { RichTextDoc, linkedItemIds, wordsIn } from '../rich-text.js';
import type { BlockDefinition } from '../block-types.js';
import { BlockAction } from './action.js';
import { EXAMPLE_IDS } from './example-ids.js';
import { IMAGE_USE, altRule, imageFields, imageRefs, imageUseFields } from './image-use.js';

const props = z
  .object({
    title: localized(z.string().min(1).max(200)),
    body: localized(RichTextDoc),
    actions: z.array(BlockAction).max(1).default([]),
    image: z.object(IMAGE_USE).strict().superRefine(altRule).optional(),
  })
  .strict();

const doc = (...paragraphs: string[]): RichTextDoc => ({
  type: 'doc',
  content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
});
const landscape = {
  mediaId: EXAMPLE_IDS.image,
  decorative: false,
  alt: {
    nl: 'Demonstranten met spandoeken op het Malieveld',
    en: 'Protesters with banners on the Malieveld',
  },
};

// The examples are the extremes a row has to survive as well as the ordinary case: the browser
// gate measures how much of an image stays visible on the second and the third.
export const rowDefinition: BlockDefinition<typeof props, 1> = {
  version: 1,
  props,
  fields: [
    { key: 'title', kind: 'text', localized: true },
    { key: 'body', kind: 'rich-text' },
    { key: 'actions', kind: 'actions', min: 0, max: 1 },
    { key: 'image', kind: 'group', optional: 'omit', fields: imageUseFields },
  ],
  variants: {},
  localized: (p) => [
    { path: ['title'], value: p.title, required: true },
    { path: ['body'], value: p.body, required: true },
    ...p.actions.map((a, i) => ({
      path: ['actions', i, 'label'],
      value: a.label,
      required: true,
    })),
    ...(p.image ? imageFields(['image'], p.image) : []),
  ],
  references: (p) => [
    ...Object.values(p.body).flatMap((d) =>
      d ? linkedItemIds(d).map((refId) => ({ type: 'item' as const, refId })) : []
    ),
    ...p.actions.flatMap((a) =>
      a.target.kind === 'item' ? [{ type: 'item' as const, refId: a.target.itemId }] : []
    ),
    ...(p.image ? imageRefs(p.image) : []),
  ],
  examples: [
    {
      name: 'row-landscape',
      props: {
        title: { nl: 'Samen naar het Malieveld', en: 'Together to the Malieveld' },
        body: {
          nl: doc(
            'Elk voorjaar trekken we met honderden buurtbewoners naar Den Haag. We nemen de verhalen mee die we het hele jaar verzamelen, en bieden ze aan de Kamer aan.',
            'Wie niet kan reizen, helpt vanuit huis: met een spandoek, een brief of een belletje naar de lokale krant.'
          ),
          en: doc(
            'Every spring we travel to The Hague with hundreds of neighbours. We bring the stories we collect all year, and present them to parliament.',
            'Those who cannot travel help from home: with a banner, a letter or a call to the local paper.'
          ),
        },
        actions: [
          {
            label: { nl: 'Ga mee', en: 'Join us' },
            target: { kind: 'item', itemId: EXAMPLE_IDS.item },
          },
        ],
        image: {
          ...landscape,
          caption: { nl: 'Vorig jaar stonden we er met zeshonderd.', en: '' },
          credit: { work: null, photographer: 'Sam de Vries' },
        },
      },
    },
    {
      name: 'row-portrait-short',
      note: 'One sentence beside a portrait image: the image keeps its shape.',
      props: {
        title: { nl: 'Buiten beginnen', en: 'Start outside' },
        body: {
          nl: doc('We werken het liefst op straat, waar het gebeurt.'),
          en: doc('We prefer to work in the street, where it happens.'),
        },
        image: {
          mediaId: EXAMPLE_IDS.portrait,
          decorative: false,
          alt: { nl: 'Een vrijwilliger met een klembord', en: 'A volunteer with a clipboard' },
        },
      },
    },
    {
      name: 'row-landscape-long',
      note: 'About 160 words beside an image: the text runs on below it.',
      props: {
        title: { nl: 'Van klacht naar plan', en: 'From complaint to plan' },
        body: {
          nl: doc(
            'Een plan voor de buurt begint bijna altijd met een klacht. De bus rijdt niet meer, het pleintje staat vol auto’s, of de bibliotheek gaat een dag minder open. We gaan dan eerst langs de deuren en vragen wat mensen zelf zien, want de klacht die op tafel ligt is zelden het hele verhaal.',
            'Daarna zetten we de antwoorden op een rij en zoeken we uit wie erover gaat. Dat is soms de gemeente, soms een vervoerder en soms de buurt zelf. Met een handvol bewoners schrijven we een voorstel van een bladzijde, met een bedrag en een datum erin, zodat niemand eromheen kan.',
            'Dan begint het lange deel. We zitten bij de vergaderingen, bellen de wethouder na en houden op ons eigen prikbord bij wat er is toegezegd. Van de twaalf plannen die we de afgelopen drie jaar indienden zijn er zeven uitgevoerd. De andere vijf liggen nog op tafel, en daar blijven ze liggen tot er een antwoord is.'
          ),
          en: doc(
            'A plan for the neighbourhood almost always starts with a complaint. The bus no longer runs, the square is full of cars, or the library opens one day less. We then go from door to door first and ask what people see for themselves, because the complaint on the table is rarely the whole story.',
            'After that we line up the answers and find out who is in charge of it. Sometimes that is the council, sometimes a bus company and sometimes the neighbourhood itself. With a handful of residents we write a proposal of one page, with an amount and a date in it, so nobody can get around it.',
            'Then the long part begins. We sit in on the meetings, call the alderman afterwards and keep track of every promise on our own notice board. Of the twelve plans we submitted over the past three years, seven have been carried out. The other five are still on the table, and that is where they stay until there is an answer.'
          ),
        },
        image: landscape,
      },
    },
    {
      name: 'row-without-image',
      note: 'Without an image the title stands beside its text.',
      props: {
        title: { nl: 'Wat we niet doen', en: 'What we do not do' },
        body: {
          nl: doc(
            'We nemen geen geld aan van bedrijven waarover we schrijven, en we ondertekenen geen oproepen van politieke partijen.',
            'Wat we wel aannemen, staat elk jaar in het jaarverslag, tot op de euro.'
          ),
          en: doc(
            'We take no money from companies we write about, and we sign no appeals by political parties.',
            'What we do accept is in the annual report every year, down to the last euro.'
          ),
        },
        actions: [
          {
            label: { nl: 'Lees het jaarverslag', en: 'Read the annual report' },
            target: { kind: 'url', url: 'https://example.org/jaarverslag' },
          },
        ],
      },
    },
  ],
};

/**
 * How many words keep a row in proportion: fewer leave most of a half empty, more run on below
 * the image. Without an image only the lower one counts, since a title has no box to outgrow.
 */
export const ROW_WORDS = { min: 30, max: 80 } as const;

export type RowLengthMessage =
  'content.row.few-beside-image' | 'content.row.few-beside-title' | 'content.row.many-beside-image';

/** What is out of proportion in a row of this many words, or null. No words is no text yet. */
export function rowLength(words: number, image: boolean): RowLengthMessage | null {
  if (words > 0 && words < ROW_WORDS.min)
    return image ? 'content.row.few-beside-image' : 'content.row.few-beside-title';
  return image && words > ROW_WORDS.max ? 'content.row.many-beside-image' : null;
}

/** Whether the page sets its rows side by side: one in the frame layout, which no article has. */
export const setsRowsWide = (doc: { presentation?: object | undefined }): boolean =>
  !!doc.presentation && 'layout' in doc.presentation && doc.presentation.layout === 'frame';

/**
 * The rows whose text in `locale` is short or long for what stands beside it: advice next to
 * `altWarnings`, never a refusal, and per locale because a translation is rarely as long. Only on
 * a page in the frame layout, the one place where a row stands side by side. Rejected: a limit in
 * the schema, which would refuse a text an import or a translation brings.
 */
export function rowLengthWarnings(
  doc: {
    blocks: readonly { id: string; type: string; props: unknown }[];
    presentation?: object | undefined;
  },
  locale: string
): { path: string; blockId: string; message: RowLengthMessage; params: { words: string } }[] {
  if (!setsRowsWide(doc)) return [];
  return doc.blocks.flatMap((b, i) => {
    if (b.type !== 'row') return [];
    const { body, image } = b.props as z.infer<typeof props>;
    const words = wordsIn(body[locale]);
    const message = rowLength(words, !!image);
    return message
      ? [
          {
            path: `blocks.${i}.props.body`,
            blockId: b.id,
            message,
            params: { words: String(words) },
          },
        ]
      : [];
  });
}
