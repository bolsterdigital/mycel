// What a `stories` block shows (ADR 042 rule 2), for the site and for mail alike: each entry in
// the editor's order as a card. A piece of the site is read when the host is, from its published
// revision in this locale, as an overview card reads it (`cardEntry`: featured title, else title;
// featured description, else lead; the featured image along its chain), so a correction to the
// piece reaches every edition not yet sent. One that is not published here, is in the trash or is
// an edition drops out, as a pin does; a restricted one is its teaser card. A piece elsewhere is
// the block's own title, sentence, address and image. One query for all internal pieces.
// Rejected: a use case of its own, which would give MCP and HTTP a second way to read cards that
// `content.published.get` already carries in the render model.

import type { TransactionContext } from '../../ports.js';
import type { ImagePlacement } from '../../media/placement.js';
import type { BlockProps } from '../blocks.js';
import { contentPath } from '../public.js';
import { cardEntry } from './overview.js';
import '../ports.js';
import '../../theme/ports.js';

export interface StoryCard {
  /** A piece elsewhere: its link leaves the site. */
  external: boolean;
  title: string;
  summary: string | null;
  /** An image of the tenant's library; whoever renders it checks that it is public and ready. */
  imageId: string | null;
  /** What the image says in this locale; null when it is decorative beside the title. */
  imageAlt: string | null;
  imagePlacement?: ImagePlacement | undefined;
  /** Site-root path of a piece of the site, absolute address of one elsewhere. */
  href: string;
  /** For members or a tier (ADR 016): the card says so, and its address serves the teaser. */
  restricted: boolean;
}

export async function storiesOf(
  ctx: TransactionContext,
  props: BlockProps<'stories'>,
  locale: string,
  defaultLocale: string
): Promise<StoryCard[]> {
  const ids = props.stories.flatMap((s) => (s.itemId ? [s.itemId] : []));
  const rows = ids.length
    ? await ctx.content.publishedCards(
        { locale, ids, order: 'newest', restricted: true },
        0,
        ids.length
      )
    : [];
  const site = rows.length ? (await ctx.siteSettings.images()).value : null;
  const { timeZone } = (await ctx.siteSettings.general()).value;
  return props.stories.flatMap((s): StoryCard[] => {
    if (s.itemId) {
      const row = rows.find((r) => r.itemId === s.itemId);
      if (!row || !site) return [];
      const card = cardEntry(row, false, locale, site, timeZone);
      return [
        {
          external: false,
          title: card.title,
          summary: card.summary,
          imageId: card.imageId,
          imageAlt: null,
          imagePlacement: card.imagePlacement,
          href: contentPath(card, locale, defaultLocale),
          restricted: card.restricted,
        },
      ];
    }
    const title = s.title?.[locale];
    if (!title || !s.url) return [];
    return [
      {
        external: true,
        title,
        summary: s.text?.[locale] ?? null,
        imageId: s.image?.mediaId ?? null,
        imageAlt: (!s.image?.decorative && s.image?.alt?.[locale]) || null,
        href: s.url,
        restricted: false,
      },
    ];
  });
}
