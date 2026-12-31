// The home page when the examples go (`examples.ts`): it always stays, and loses only what would
// lead nowhere. The starter sends that revision, because what is left are still not the
// organisation's words, so the home page is an example afterwards too.
//
// Our own home page shows the others in a card and in lists. One that a hoster's software made can
// lead to them from any block: a button in a hero, a link in a text, a card. There the button or
// the link goes and the words stay; a block that is nothing without it goes whole.
// Rejected: letting the home page hold on to what it leads to (then next to nothing would go), and
// dropping every block with a link (it takes the words along).

import { Block, blockReferences } from '../content/blocks.js';
import type { ContentDocument } from '../content/model.js';
import type { ItemRecord } from '../content/ports.js';
import { storeRevision } from '../content/revisions/write.js';
import type { RichTextDoc } from '../content/rich-text.js';
import { publishItem } from '../content/service.js';
import type { TransactionContext } from '../ports.js';
import { STARTER_SENDER } from './model.js';

/** Whether a card or list has nothing left to show. */
const showsNothing = (
  block: Block,
  gone: ReadonlySet<string>,
  archived: ReadonlySet<string>,
  articlesLeft: boolean
): boolean => {
  if (block.type === 'campaign-card') return archived.has(block.props.campaignId);
  if (block.type !== 'overview') return false;
  return block.props.source === 'selection'
    ? block.props.pinned.every((pin) => gone.has(pin.itemId))
    : block.props.source === 'article' && !articlesLeft;
};

/** What stands above such a block to introduce it, and speaks of nothing without it. */
const INTRODUCED_BY: Partial<Record<Block['type'], Block['type']>> = {
  'campaign-card': 'rich-text',
  overview: 'heading',
};

/** A button, a pin, a story or a link mark that leads to one of `gone`. */
function leadsTo(entry: unknown, gone: ReadonlySet<string>): boolean {
  const { itemId, target, attrs } = (entry ?? {}) as Record<string, { itemId?: string } | string>;
  return [itemId, (target as { itemId?: string })?.itemId, (attrs as { itemId?: string })?.itemId]
    .filter((id) => typeof id === 'string')
    .some((id) => gone.has(id as string));
}

/** `props` without those, however deep: all of them stand in a list. */
function without(props: unknown, gone: ReadonlySet<string>): unknown {
  if (Array.isArray(props))
    return props.filter((entry) => !leadsTo(entry, gone)).map((entry) => without(entry, gone));
  if (typeof props !== 'object' || props === null) return props;
  return Object.fromEntries(
    Object.entries(props).map(([key, value]) => [key, without(value, gone)])
  );
}

/** The block without what leads to `gone`; null when it is no whole block then. */
function unlinked(block: Block, gone: ReadonlySet<string>): Block | null {
  const leads = (b: Block) => blockReferences([b]).items.some((id) => gone.has(id));
  if (!leads(block)) return block;
  const rest = Block.safeParse({ ...block, props: without(block.props, gone) });
  return rest.success && !leads(rest.data) ? rest.data : null;
}

/** Two texts that came to stand next to each other are one: a page may not hold them apart. */
function joinTexts(blocks: readonly Block[]): Block[] {
  const joined: Block[] = [];
  for (const block of blocks) {
    const last = joined.at(-1);
    if (block.type !== 'rich-text' || last?.type !== 'rich-text') {
      joined.push(block);
      continue;
    }
    const content: Partial<Record<string, RichTextDoc>> = { ...last.props.content };
    for (const [locale, more] of Object.entries(block.props.content)) {
      const first = content[locale];
      if (more)
        content[locale] = first ? { ...first, content: [...first.content, ...more.content] } : more;
    }
    joined[joined.length - 1] = { ...last, props: { ...last.props, content } } as Block;
  }
  return joined;
}

/** Take what leads to `gone` off the home page, live and in the draft. */
export async function clearHome(
  ctx: TransactionContext,
  home: ItemRecord,
  gone: ReadonlySet<string>,
  archived: ReadonlySet<string>
): Promise<void> {
  const latest = await ctx.content.revision(home.id, home.latestRevisionId);
  if (latest?.document.type !== 'page') return;
  const { document } = latest;
  const articles = await ctx.content.publishedCards(
    { locale: document.defaultLocale, type: 'article', exclude: [...gone], order: 'newest' },
    0,
    1
  );
  const left = document.blocks.map((block) =>
    showsNothing(block, gone, archived, articles.length > 0) ? null : unlinked(block, gone)
  );
  const target = document.presentation?.action?.target;
  const button = target?.kind === 'item' && gone.has(target.itemId);
  if (!button && left.every((block, i) => block === document.blocks[i])) return;
  const blocks = joinTexts(
    left.filter((block, i): block is Block => {
      const next = document.blocks[i + 1];
      return !!block && !(next && !left[i + 1] && INTRODUCED_BY[next.type] === block.type);
    })
  );
  const { action, ...presentation } = document.presentation ?? {};
  const next: ContentDocument = {
    ...document,
    blocks,
    ...(document.presentation && {
      presentation: { ...presentation, ...(action && !button && { action }) },
    }),
  };
  const starter: TransactionContext = {
    ...ctx,
    principal: { ...ctx.principal, actor: { kind: 'system', job: STARTER_SENDER } },
  };
  const { revision } = await storeRevision(starter, home, next);
  for (const { locale, publishedRevisionId } of home.publication)
    if (publishedRevisionId)
      await publishItem.handler(starter, { itemId: home.id, revisionId: revision.id, locale });
}
