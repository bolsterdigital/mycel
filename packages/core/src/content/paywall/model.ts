// How a site asks its readers to sign up or pay (ADR 050): one versioned value on the site's
// settings row. It says how the message looks, what it offers and how a new article starts; who
// may read an article is that article's own `access` (`../access/model.ts`), and nothing that
// decides or cuts reads this value (rule 1).
//
// One flat object with the chosen `form`, which keeps what another form uses: a newsroom that
// tries `closable` for a month finds its free articles, its texts and its access for new articles
// again. Rejected: a union per form, where every change of form throws the rest away, and a
// boolean "paywall on", which would let somebody believe that text is closed while it is not.

import { z } from 'zod';
import { localized } from '../../i18n/locale.js';
import { allBlocks, type BlockInput } from '../blocks.js';
import type { Access, ContentDocument, NewDocumentInput } from '../model.js';

export const PAYWALL_FORMS = ['none', 'closable', 'metered', 'hard'] as const;
export const PaywallForm = z.enum(PAYWALL_FORMS);
export type PaywallForm = z.infer<typeof PaywallForm>;

/** The forms that put a message on an open article and keep no text back. */
export const isSoft = (form: PaywallForm): boolean => form === 'closable' || form === 'metered';

/**
 * The access a new article starts with under `hard` (rule 3). There is no `marker`: that boundary
 * is a block the editor places, and a new article that has one gets it (`newArticleAccess`).
 */
const NewArticles = z
  .object({
    level: z.enum(['members', 'tier']),
    tierIds: z.array(z.string().guid()).min(1).max(20).optional(),
    teaser: z
      .union([z.literal('lead'), z.object({ blocks: z.number().int().min(1).max(1000) }).strict()])
      .default('lead'),
  })
  .strict();

/** The site's own words per locale; a locale or a part without them follows the catalogue. */
const Words = z
  .object({
    title: localized(z.string().trim().min(1).max(120)).optional(),
    body: localized(z.string().trim().min(1).max(500)).optional(),
  })
  .strict();

export const Paywall = z
  .object({
    form: PaywallForm,
    /** How many open articles a browser reads per calendar month before a `metered` message. */
    freeArticles: z.number().int().min(1).max(20).default(3),
    /** What opens an article at the limit of `metered` (rule 6). */
    opensWith: z.enum(['newsletter', 'subscription']).default('newsletter'),
    /** The signup form the message offers; null offers no newsletter. */
    newsletterFormId: z.string().guid().nullable().default(null),
    newArticles: NewArticles.nullable().default(null),
    /** The words of the message on an open article. */
    message: Words.prefault({}),
    /** The words of the wall on a closed article, whatever the form. */
    wall: Words.prefault({}),
  })
  .strict()
  .superRefine((paywall, ctx) => {
    const issue = (path: string[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    const { form, newArticles } = paywall;
    if (form === 'hard' && !newArticles)
      issue(['newArticles'], 'site.paywall.new-articles.required');
    if (newArticles?.level === 'tier' && !newArticles.tierIds)
      issue(['newArticles', 'tierIds'], 'content.access.tier-ids-required');
    if (newArticles?.level === 'members' && newArticles.tierIds)
      issue(['newArticles', 'tierIds'], 'content.access.tier-ids-unexpected');
  });
export type Paywall = z.infer<typeof Paywall>;
export const DEFAULT_PAYWALL: Paywall = Paywall.parse({ form: 'none' });

/**
 * The access of a new document whose input names none (rule 3), written on its first revision and
 * the article's own from then on. Only `hard` closes, and only an article: a page starts open, and
 * so does a newsletter edition, which is mailed whole and could not be sent closed.
 *
 * A single `paywall` block in the article is where it closes. A teaser of `n` blocks always leaves
 * the last block behind the wall, because an article sent as one long text would otherwise start
 * "closed" with every word in front; an article with too few blocks for it starts with its lead.
 */
export function newArticleAccess(
  paywall: Paywall,
  doc: Pick<NewDocumentInput, 'type' | 'profile'>,
  blocks: readonly BlockInput[]
): Access {
  const { form, newArticles } = paywall;
  if (form !== 'hard' || !newArticles || doc.type !== 'article' || doc.profile === 'edition')
    return { level: 'public', teaser: 'lead' };
  return closedAccess(newArticles, blocks);
}

/** These readers and this teaser on an article with these blocks; the rules are the ones above. */
function closedAccess(
  { teaser, ...who }: NonNullable<Paywall['newArticles']>,
  blocks: readonly BlockInput[]
): Access {
  if (allBlocks(blocks).some((b) => b.type === 'paywall')) return { ...who, teaser: 'marker' };
  if (teaser === 'lead') return { ...who, teaser };
  const shown = Math.min(teaser.blocks, blocks.length - 1);
  return { ...who, teaser: shown > 0 ? { blocks: shown } : 'lead' };
}

type ArticleDocument = Extract<ContentDocument, { type: 'article' }>;

/**
 * An existing article closed or opened by hand (rule 3): a proposal for a save, never a side effect
 * of the setting. Closing gives the access the site chose for new articles, or every signed-in
 * reader while it chose none. What is closed already keeps its own readers, because the site's
 * choice can be wider than they are. An edition stays as it is: a closed one cannot be mailed.
 */
export function articleReadBy(
  doc: ArticleDocument,
  who: 'open' | 'closed',
  newArticles: Paywall['newArticles']
): ArticleDocument {
  const closed = doc.access.level !== 'public';
  if (doc.profile === 'edition' || closed === (who === 'closed')) return doc;
  // The boundary stays where it was: a `paywall` block is refused without its `marker` teaser.
  if (who === 'open') return { ...doc, access: { level: 'public', teaser: doc.access.teaser } };
  // `paywall: false` keeps a message off an open article and is refused on a closed one (rule 4).
  const { paywall: _off, ...rest } = doc;
  const access = closedAccess(newArticles ?? { level: 'members', teaser: 'lead' }, doc.blocks);
  return { ...rest, access };
}
