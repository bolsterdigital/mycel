// The words of a starter site as one list of fields: ours, per topic and language (`nl/`), or a
// site's own in the same shape. The pack decides every page, block, link and photo, so whoever
// fills the list in, a person or a text model, can only choose words, and one check holds them all.
// The lengths are what the pages were designed with: a title on two lines of a phone, a lead that
// stays above the fold.
// Rejected: a text model that makes pages or blocks (every site different, nothing to approve
// beforehand), and loose texts written per site.

import { z } from 'zod';

/** The most characters of each kind of text. */
export const FILLING_MAX = { title: 60, lead: 200, paragraph: 420, line: 110 } as const;

/**
 * A link, an address or a phone number. An example that names one sends a visitor of a real site
 * to somebody who has nothing to do with it.
 */
const CONTACT = /https?:|www\.|@|\d{2}[\d -]{7,}/;

const words = (kind: keyof typeof FILLING_MAX) =>
  z
    .string()
    .trim()
    .min(1)
    .max(FILLING_MAX[kind])
    .refine((text) => !CONTACT.test(text), 'a link, an address or a phone number is not allowed');

const paragraphs = z.array(words('paragraph')).min(1).max(4);

const Article = z.object({ title: words('title'), lead: words('lead'), paragraphs }).strict();
export type StarterArticle = z.infer<typeof Article>;

export const StarterFilling = z
  .object({
    home: z.object({ lead: words('lead'), intro: words('paragraph') }).strict(),
    petition: Article.extend({
      /** Whom the demands are put to: the heading that their list completes. */
      ask: words('title'),
      demands: z.array(words('line')).min(1).max(5),
    }).strict(),
    news: z.tuple([Article, Article]),
    about: z.object({ lead: words('lead'), paragraphs }).strict(),
    /** What a subscriber gets, above the form. */
    newsletter: words('lead'),
    /** The line in the footer of every page. */
    footer: words('line'),
  })
  .strict();
export type StarterFilling = z.infer<typeof StarterFilling>;
