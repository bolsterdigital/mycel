// `content.revision.restore`: an older revision of an item as its new draft. It writes one new
// revision, like every other save, so what it replaces stays in the history and nothing moves on
// the site: the live pointers and a planned revision keep pointing where they did (ADR 018 rules
// 1 and 3). The whole document comes back, in every language: the languages share one block tree,
// so one of them alone cannot be put back without deciding which tree the others stand in.
//
// A language the item got after that revision stays a language of the item, without the text the
// old revision never had: it may be live, and restoring a text must not take a language away.
// What the old revision refers to has to exist still; otherwise nothing is written and the
// refusal names what is gone. Rejected: a save of the old document on its own base, which merges
// (ADR 026) and so keeps exactly the changes someone wants to undo; leaving out the blocks whose
// file or form is gone, which changes a text without saying so; and publishing the older revision
// directly, which `content.item.publish` already does and which puts it live unseen.

import { z } from 'zod';
import { notFound } from '../../errors.js';
import { assertEditionWritable } from '../../mailing/edition-guard.js';
import { defineUseCase } from '../../registry.js';
import { canonicalJson } from '../../util/canonical-json.js';
import { exampleId } from '../../util/ids.js';
import { assertBase, finalize } from '../merge/prepare.js';
import { ItemWithRevision, lockItem, toContentItem } from '../service.js';
import { storeRevision } from './write.js';

export const restoreItemRevision = defineUseCase({
  name: 'content.revision.restore',
  kind: 'command',
  description:
    'Save an older revision of an item as its new draft, whole and in every language; what is live or planned stays as it is, and the revision it replaces stays in the list. baseRevisionId is the latest revision you read: a newer one fails with conflict. A language added since stays, without text; a file, form or item the old revision uses and that no longer exists fails with invalid_input. Restoring what the latest revision already says writes nothing.',
  requires: 'content:write',
  input: z
    .object({
      itemId: z.string().guid(),
      revisionId: z.string().guid(),
      baseRevisionId: z.string().guid(),
    })
    .strict(),
  output: ItemWithRevision,
  examples: [
    {
      input: {
        itemId: exampleId(0x1),
        revisionId: exampleId(0x2),
        baseRevisionId: exampleId(0x3),
      },
    },
  ],
  async handler(ctx, { itemId, revisionId, baseRevisionId }) {
    const item = await lockItem(ctx, itemId);
    await assertEditionWritable(ctx, item);
    const [old, latest] = [
      await ctx.content.revision(itemId, revisionId),
      await ctx.content.revision(itemId, item.latestRevisionId),
    ];
    if (!old || !latest) throw notFound('revision');
    const locales = [...new Set([...old.document.locales, ...latest.document.locales])];
    const document = finalize(ctx, { ...old.document, locales }, old.document.blocks);
    // Before the base check, so a second press of the button finds its work done.
    if (canonicalJson(document) === canonicalJson(latest.document))
      return { item: toContentItem(item), revision: latest };
    assertBase(item, baseRevisionId);
    return storeRevision(ctx, item, document, { restored: { revisionId } });
  },
});
