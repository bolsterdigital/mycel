// Copying a revision is a domain operation, shared by the article and newsletter fronts.
import { z } from 'zod';
import { notFound } from '../../errors.js';
import { localized } from '../../i18n/locale.js';
import { defineUseCase } from '../../registry.js';
import { exampleId } from '../../util/ids.js';
import type { ContentDocumentInput } from '../model.js';
import { freeSlug, slugTaken } from '../address/slugs.js';
import { finalize } from '../merge/prepare.js';
import { assertReferences, insertDraft, ItemWithRevision } from '../service.js';

// A copy of what the item says now, as a draft nobody has published: its latest revision, also
// when a published one differs. Block ids stay, because a document refers to its own blocks
// (machine-translation markers, a teaser) and an id only has to be unique within its document.
// An article's corrections and e-mail delivery stay behind, except an edition's delivery
// settings start its next draft (ADR 042 rule 3). So does an event's registration, whose form
// belongs to one event. Rejected: copying in the route with `content.item.create`, which would give the
// API and MCP no duplicate and leave those two rules to each front.
export const duplicateItem = defineUseCase({
  name: 'content.item.duplicate',
  kind: 'command',
  description:
    "Copy an item's latest revision into a new draft with its own slug; `title` replaces the title per locale, and an article's corrections and e-mail delivery stay behind (editions keep delivery settings), as does an event's registration.",
  requires: 'content:write',
  consumes: null,
  input: z.object({
    itemId: z.string().guid(),
    title: localized(z.string().min(1).max(200)).optional(),
    editionListId: z
      .string()
      .regex(/^[a-z0-9][a-z0-9-]{0,62}$/)
      .optional(),
  }),
  output: ItemWithRevision,
  examples: [{ input: { itemId: exampleId(0x1) } }],
  async handler(ctx, { itemId, title, editionListId }) {
    const item = await ctx.content.lock(itemId);
    if (!item) throw notFound('item');
    const latest = await ctx.content.revision(itemId, item.latestRevisionId);
    if (!latest) throw notFound('revision');
    const { blocks, ...source } = latest.document;
    const delivery =
      source.type === 'article' && source.profile === 'edition'
        ? editionListId
          ? {
              ...source.delivery,
              email: { subject: {}, ...source.delivery.email, listId: editionListId },
            }
          : source.delivery
        : undefined;
    const document = {
      ...source,
      title: { ...source.title, ...title },
      ...(source.type === 'article' ? { corrections: [], delivery } : {}),
      ...(source.type === 'page' && source.event
        ? { event: { ...source.event, registration: undefined } }
        : {}),
    } as ContentDocumentInput;
    // insertDraft clears the send-time resolutions while retaining the editorial selection.
    const doc = finalize(ctx, document, blocks);
    const slug = await freeSlug(ctx, doc);
    await assertReferences(ctx, doc);
    return insertDraft(ctx, slug, doc, () => slugTaken(doc.type, slug));
  },
});
