// Block operations, `content_block_refs` and `content.item.find` against Postgres (TODO #8b1,
// migration 0017): what memory cannot prove. Eight operations on one base end in exactly one
// revision through the item lock; after every save the refs table holds exactly the references
// of that revision and nothing for another tenant; the rows are immutable for mycel_app; and
// find and liveReferences follow the publication pointers in SQL. Skips without DATABASE_URL and
// APP_DATABASE_URL; in CI that is a failure.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'kysely';
import {
  Invoker,
  buildRegistry,
  documentReferences,
  useCases,
  type Principal,
  type Revision,
} from '@mycel/core';
import {
  FakeClock,
  FakeDns,
  FakeInputHasher,
  FakeSigner,
  adminOf,
  memoryPlatform,
  principal,
  probeForm,
  runSuffix,
} from '@mycel/core/testing';
import { createDb, createUnitOfWork, uuidv7, uuidv7Ids, withTenant } from './index.js';
import { requireDatabase, testTenant, migrateSchema } from './testing.js';

const { skip, operator: operatorUrl, app: appUrl } = requireDatabase('app');

describe.skipIf(skip)('content operations conformance', () => {
  const operatorDb = createDb(operatorUrl);
  const appDb = createDb(appUrl);
  const run = runSuffix();
  const uow = createUnitOfWork(appDb, {
    clock: new FakeClock(),
    ids: uuidv7Ids,
    signer: new FakeSigner(),
    inputHasher: new FakeInputHasher(),
    dns: new FakeDns(),
    platform: memoryPlatform,
  });
  const invoker = new Invoker(buildRegistry(), uow);
  let tenantA = '';
  let tenantB = '';
  const formA = uuidv7();
  const formB = uuidv7();

  const para = (text: string, itemId?: string) => ({
    type: 'paragraph' as const,
    content: [
      {
        type: 'text' as const,
        text,
        ...(itemId ? { marks: [{ type: 'link' as const, attrs: { itemId } }] } : {}),
      },
    ],
  });
  const richText = (id: string, ...content: ReturnType<typeof para>[]) => ({
    id,
    type: 'rich-text' as const,
    version: 1 as const,
    props: { content: { nl: { type: 'doc' as const, content } } },
  });
  const signup = (id: string, formId: string) => ({
    id,
    type: 'signup-form' as const,
    version: 1 as const,
    props: { formId },
  });
  const heading = (id: string) => ({
    id,
    type: 'heading' as const,
    version: 1 as const,
    props: { text: { nl: id } },
  });
  const page = (slug: string, blocks: object[], p = adminOf(tenantA)) =>
    invoker.run(useCases.createItem, p, {
      slug: `${slug}-${run}`,
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: slug },
        blocks,
      } as never,
    });

  /** The refs rows of one revision as mycel_app sees them under `p`'s tenant. */
  const refsOf = (revisionId: string, p = adminOf(tenantA)) =>
    withTenant(appDb, p, (trx) =>
      trx
        .selectFrom('content_block_refs')
        .select(['tenant_id', 'item_id', 'block_id', 'type', 'ref_id'])
        .where('revision_id', '=', revisionId)
        .execute()
    );
  const expected = (r: Revision, tenantId = tenantA) =>
    documentReferences(r.document)
      .map((x) => ({
        tenant_id: tenantId,
        item_id: r.itemId,
        block_id: x.blockId,
        type: x.type,
        ref_id: x.refId,
      }))
      .sort(byRow);
  const byRow = (x: { type: string; ref_id: string; block_id: string | null }, y: typeof x) =>
    `${x.type}${x.ref_id}${x.block_id}`.localeCompare(`${y.type}${y.ref_id}${y.block_id}`);

  beforeAll(async () => {
    await migrateSchema(operatorUrl);
    const tenant = (slug: string) => testTenant(operatorDb, slug);
    tenantA = (await tenant(`op-a-${run}`)).id;
    tenantB = (await tenant(`op-b-${run}`)).id;
    await uow.run(adminOf(tenantA), (ctx) => ctx.forms.insert(probeForm(formA)));
    await uow.run(adminOf(tenantB), (ctx) => ctx.forms.insert(probeForm(formB)));
  });

  afterAll(async () => {
    await operatorDb.destroy();
    await appDb.destroy();
  });

  it('restores an older revision as the draft, lists where it came from, and only for its site', async () => {
    const page = (title: string) => ({
      type: 'page' as const,
      defaultLocale: 'nl',
      locales: ['nl'],
      title: { nl: title },
      blocks: [richText('body', para(title))],
    });
    const { item, revision } = await invoker.run(useCases.createItem, adminOf(tenantA), {
      slug: `restore-${run}`,
      document: page('first'),
    });
    const next = await invoker.run(useCases.updateItem, adminOf(tenantA), {
      itemId: item.id,
      baseRevisionId: revision.id,
      document: page('second'),
    });
    const input = { itemId: item.id, revisionId: revision.id, baseRevisionId: next.revision.id };
    await expect(
      invoker.run(useCases.restoreItemRevision, adminOf(tenantB), input)
    ).rejects.toMatchObject({ code: 'not_found' });
    const restored = await invoker.run(useCases.restoreItemRevision, adminOf(tenantA), input);
    expect(restored.revision.document).toEqual(revision.document);
    const { revisions } = await invoker.run(useCases.listRevisions, adminOf(tenantA), {
      itemId: item.id,
    });
    expect(revisions.map((r) => r.provenance)).toEqual([
      { restored: { revisionId: revision.id } },
      undefined,
      undefined,
    ]);
  });

  it('preserves pending locales across transactional split/save/remove and refuses stale or cross-tenant approval', async () => {
    const created = await invoker.run(useCases.createItem, adminOf(tenantA), {
      slug: `pending-ops-${run}`,
      document: {
        type: 'page',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Pending' },
        blocks: [richText('body', para('One'), para('Two'))],
        machineTranslation: { nl: ['blocks.body.props.content'] },
      },
    });
    const target = { itemId: created.item.id };
    const human = principal({
      tenantId: tenantA,
      actor: { kind: 'operator', operatorId: uuidv7() },
    });
    const split = await invoker.run(useCases.splitInsertBlock, adminOf(tenantA), {
      ...target,
      baseRevisionId: created.revision.id,
      blockId: 'body',
      at: { nl: 1 },
      block: heading('separator'),
    });
    const saved = await invoker.run(useCases.updateItem, adminOf(tenantA), {
      ...target,
      baseRevisionId: split.revision.id,
      document: { ...split.revision.document, machineTranslation: {} },
    });
    const removed = await invoker.run(useCases.removeBlock, adminOf(tenantA), {
      ...target,
      baseRevisionId: saved.revision.id,
      blockId: 'body',
    });
    expect(removed.revision.document.machineTranslation).toEqual({ nl: ['locales'] });
    expect(JSON.stringify(removed.revision.document.blocks)).toContain('Two');
    expect(removed.item.publication).toEqual(created.item.publication);
    for (const p of [human, { ...human, tenantId: tenantB }]) {
      await expect(
        invoker.run(useCases.approveTranslation, p, {
          ...target,
          baseRevisionId: saved.revision.id,
          locale: 'nl',
        })
      ).rejects.toMatchObject({ code: p.tenantId === tenantA ? 'conflict' : 'not_found' });
    }
    await expect(
      invoker.run(useCases.getItem, adminOf(tenantB), {
        ...target,
        revisionId: removed.revision.id,
      })
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      invoker.run(useCases.updateItem, adminOf(tenantB), {
        ...target,
        baseRevisionId: removed.revision.id,
        document: removed.revision.document,
      })
    ).rejects.toMatchObject({ code: 'not_found' });
    const revisions = await invoker.run(useCases.listRevisions, adminOf(tenantA), target);
    expect(revisions.revisions).toHaveLength(4);
    const { effective: _effective, ...read } = await invoker.run(
      useCases.getItem,
      adminOf(tenantA),
      target
    );
    expect(read).toEqual({ item: removed.item, revision: removed.revision });
    const outcomes = await Promise.allSettled([
      invoker.run(useCases.approveTranslation, human, {
        ...target,
        baseRevisionId: removed.revision.id,
        locale: 'nl',
      }),
      invoker.run(useCases.updateItem, adminOf(tenantA), {
        ...target,
        baseRevisionId: removed.revision.id,
        document: removed.revision.document,
      }),
    ]);
    // The approval keeps the strict base; the save merges (ADR 026). Approved first, the save
    // finds the newer revision, and an unchanged document merged onto it adds nothing, so it
    // writes nothing and the approval stands; saved first, the approval is the conflict. Either
    // way nothing undoes an approval, and either way one revision is added.
    const [approval, save] = outcomes;
    expect(save).toMatchObject({ status: 'fulfilled' });
    if (approval!.status === 'rejected')
      expect(approval!.reason).toMatchObject({ code: 'conflict' });
    const approved = approval!.status === 'fulfilled';
    expect(
      (await invoker.run(useCases.listRevisions, adminOf(tenantA), target)).revisions
    ).toHaveLength(5);
    const latest = await invoker.run(useCases.getItem, adminOf(tenantA), target);
    if (approved) expect(latest.revision.document.machineTranslation).toBeUndefined();
    else expect(latest.revision.document.machineTranslation).toEqual({ nl: ['locales'] });
    expect(latest.item.publication).toEqual(created.item.publication);
  });

  it('converts a hero into the header: one revision, refs moved, live revision intact (ADR 025)', async () => {
    const target = (await page('hero-target', [heading('t')])).item.id;
    const { item, revision } = await page('hero-source', [
      {
        id: 'hero',
        type: 'hero',
        version: 1,
        props: {
          title: { nl: 'hero-source' },
          body: { nl: 'Doe mee' },
          actions: [{ label: { nl: 'Lees' }, target: { kind: 'item', itemId: target } }],
        },
      },
      heading('rest'),
    ]);
    const admin = adminOf(tenantA);
    await invoker.run(useCases.publishItem, admin, {
      itemId: item.id,
      revisionId: revision.id,
      locale: 'nl',
    });
    const input = { itemId: item.id, baseRevisionId: revision.id, blockId: 'hero' };
    // Another tenant cannot see the item, and writes nothing.
    await expect(invoker.run(useCases.convertHero, adminOf(tenantB), input)).rejects.toMatchObject({
      code: 'not_found',
    });
    const done = await invoker.run(useCases.convertHero, admin, input);
    expect(done.retired).toEqual(['hero']);
    expect(done.revision.document.lead).toEqual({ nl: 'Doe mee' });
    expect(done.revision.document.blocks.map((b) => b.type)).toEqual(['cta', 'heading']);
    // The action's reference now hangs on the CTA; the old revision keeps its own row.
    expect((await refsOf(done.revision.id)).map((r) => [r.block_id, r.ref_id])).toEqual([
      [done.created[0], target],
    ]);
    expect((await refsOf(revision.id)).map((r) => [r.block_id, r.ref_id])).toEqual([
      ['hero', target],
    ]);
    const stored = await invoker.run(useCases.getItem, admin, {
      itemId: item.id,
      revisionId: revision.id,
    });
    expect(stored.revision.document.blocks.map((b) => b.type)).toEqual(['hero', 'heading']);
    expect(done.item.publication[0]?.publishedRevisionId).toBe(revision.id);
    // A second try on the old base is a typed conflict, and writes nothing.
    await expect(invoker.run(useCases.convertHero, admin, input)).rejects.toMatchObject({
      code: 'conflict',
    });
    const { revisions } = await invoker.run(useCases.listRevisions, admin, { itemId: item.id });
    expect(revisions).toHaveLength(2);
  });

  it('rebases eight concurrent operations on different blocks under the lock, refs included (ADR 027)', async () => {
    for (let round = 0; round < 3; round++) {
      const ids = Array.from({ length: 8 }, (_, i) => `h${i}`);
      const { item, revision } = await page(`race-op-${round}`, [
        signup('f', formA),
        ...ids.map((id) => heading(id)),
      ]);
      const base = { itemId: item.id, baseRevisionId: revision.id };
      const results = await Promise.all(
        ids.map((blockId) =>
          invoker.run(useCases.setBlockProps, adminOf(tenantA), {
            ...base,
            blockId,
            props: { text: { nl: `nieuw ${blockId}` } },
          })
        )
      );
      // Every one landed, in some order, each on the revision before it: nothing was lost.
      const { revisions } = await invoker.run(useCases.listRevisions, adminOf(tenantA), {
        itemId: item.id,
      });
      expect(revisions).toHaveLength(9);
      const latest = await invoker.run(useCases.getItem, adminOf(tenantA), { itemId: item.id });
      expect(
        latest.revision.document.blocks.map((b) => (b.props as { text?: { nl: string } }).text?.nl)
      ).toEqual([undefined, ...ids.map((id) => `nieuw ${id}`)]);
      // The one that found its base newest wrote plainly; every other one names the merge.
      const merged = results.filter((r) => r.revision.provenance);
      expect(merged).toHaveLength(7);
      for (const r of merged)
        expect(r.revision.provenance).toMatchObject({
          merged: { baseRevisionId: revision.id },
        });
      const rows = await withTenant(appDb, adminOf(tenantA), (trx) =>
        trx
          .selectFrom('content_block_refs')
          .select('revision_id')
          .distinct()
          .where('item_id', '=', item.id)
          .execute()
      );
      expect(rows.map((r) => r.revision_id).sort()).toEqual(revisions.map((r) => r.id).sort());
    }
  });

  it('lets exactly one of eight concurrent operations on one block win, refs included', async () => {
    for (let round = 0; round < 3; round++) {
      const { item, revision } = await page(`race-one-${round}`, [
        richText('t', para('een'), para('twee')),
        signup('f', formA),
        heading('h'),
      ]);
      const base = { itemId: item.id, baseRevisionId: revision.id };
      // Each one changes or removes `h`, so whichever lands first moves the footing of the rest.
      // (A move would not: removing or changing a block someone moved is rebased.)
      const ops = [
        () => invoker.run(useCases.removeBlock, adminOf(tenantA), { ...base, blockId: 'h' }),
        ...Array.from(
          { length: 3 },
          (_, i) => () =>
            invoker.run(useCases.setBlockProps, adminOf(tenantA), {
              ...base,
              blockId: 'h',
              props: { text: { nl: `anders ${i}` } },
            })
        ),
      ];
      const results = await Promise.allSettled(
        Array.from({ length: 8 }, (_, i) => ops[i % ops.length]!())
      );
      const won = results.filter((r) => r.status === 'fulfilled') as PromiseFulfilledResult<{
        revision: Revision;
      }>[];
      const lost = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
      expect(won).toHaveLength(1);
      for (const l of lost)
        expect(l.reason).toMatchObject({
          code: 'conflict',
          issues: expect.arrayContaining([
            expect.objectContaining({ message: 'content.revision.conflict-value' }),
          ]),
        });
      const { revisions } = await invoker.run(useCases.listRevisions, adminOf(tenantA), {
        itemId: item.id,
      });
      expect(revisions.map((r) => r.id)).toEqual([won[0]!.value.revision.id, revision.id]);
      // The losers left no refs behind: only the two revisions have rows.
      const rows = await withTenant(appDb, adminOf(tenantA), (trx) =>
        trx
          .selectFrom('content_block_refs')
          .select('revision_id')
          .distinct()
          .where('item_id', '=', item.id)
          .execute()
      );
      expect(rows.map((r) => r.revision_id).sort()).toEqual(
        [won[0]!.value.revision.id, revision.id].sort()
      );
    }
  });

  it('holds exactly the references of each revision after every save, per tenant', async () => {
    const target = await page('ref-target', []);
    const author = await invoker.run(useCases.createPerson, adminOf(tenantA), {
      slug: `ann-${run}`,
      name: 'Ann',
    });
    const section = await invoker.run(useCases.createSection, adminOf(tenantA), {
      slug: `bin-${run}`,
      title: { nl: 'Binnenland' },
    });
    const created = await invoker.run(useCases.createItem, adminOf(tenantA), {
      slug: `ref-story-${run}`,
      document: {
        type: 'article',
        defaultLocale: 'nl',
        locales: ['nl'],
        title: { nl: 'Verhaal' },
        blocks: [
          // The same item twice in one block is one row.
          richText('t', para('zie', target.item.id), para('en nog eens', target.item.id)),
          signup('f', formA),
        ],
        authorIds: [author.id],
        sectionIds: [section.id],
      },
    });
    let revision = created.revision;
    expect(await refsOf(revision.id).then((r) => r.sort(byRow))).toEqual(expected(revision));
    expect(await refsOf(revision.id).then((r) => r.length)).toBe(4);

    const steps = [
      (base: string) =>
        invoker.run(useCases.removeBlock, adminOf(tenantA), {
          itemId: created.item.id,
          baseRevisionId: base,
          blockId: 'f',
        }),
      (base: string) =>
        invoker.run(useCases.splitInsertBlock, adminOf(tenantA), {
          itemId: created.item.id,
          baseRevisionId: base,
          blockId: 't',
          at: { nl: 1 },
          block: signup('g', formA),
        }),
      (base: string) =>
        invoker.run(useCases.setBlockProps, adminOf(tenantA), {
          itemId: created.item.id,
          baseRevisionId: base,
          blockId: 't',
          props: { content: { nl: { type: 'doc', content: [para('geen link meer')] } } },
        }),
    ];
    for (const step of steps) {
      revision = (await step(revision.id)).revision;
      expect(await refsOf(revision.id).then((r) => r.sort(byRow))).toEqual(expected(revision));
    }
    // The last revision still links the item from the split-off second part.
    expect(
      (await refsOf(revision.id)).filter((r) => r.type === 'item').map((r) => r.block_id)
    ).toHaveLength(1);
    // Tenant B sees none of A's rows, and its own page gets rows under its own tenant only.
    expect(await refsOf(revision.id, adminOf(tenantB))).toEqual([]);
    const other = await page('ref-b', [signup('f', formB)], adminOf(tenantB));
    expect(await refsOf(other.revision.id, adminOf(tenantB))).toEqual(
      expected(other.revision, tenantB)
    );
    expect(await refsOf(other.revision.id)).toEqual([]);
  });

  it('keeps refs immutable for mycel_app', async () => {
    const { revision } = await page('ref-immutable', [signup('f', formA)]);
    const state = (q: Parameters<typeof withTenant>[2]) =>
      withTenant(appDb, adminOf(tenantA), q).then(
        () => 'ok',
        (e: { code?: string }) => e.code
      );
    expect(
      await state((trx) =>
        sql`update content_block_refs set ref_id = ${formB} where revision_id = ${revision.id}`.execute(
          trx
        )
      )
    ).toBe('42501');
    expect(
      await state((trx) =>
        sql`delete from content_block_refs where revision_id = ${revision.id}`.execute(trx)
      )
    ).toBe('42501');
  });

  it.each(['heading', 'reference'] as const)(
    'returns block ids only from revisions matching both filters (%s only in other locale)',
    async (partial) => {
      const first = await invoker.run(useCases.createItem, adminOf(tenantA), {
        slug: `find-locales-${partial}-${run}`,
        document: {
          type: 'page',
          defaultLocale: 'nl',
          locales: ['nl', 'en'],
          title: { nl: 'Titel', en: 'Title' },
          blocks: [
            { ...heading('match-heading'), props: { text: { nl: 'Kop', en: 'Heading' } } },
            signup('match-form', formA),
          ],
        },
      });
      await invoker.run(useCases.publishItem, adminOf(tenantA), {
        itemId: first.item.id,
        revisionId: first.revision.id,
        locale: 'nl',
      });
      const second = await invoker.run(useCases.updateItem, adminOf(tenantA), {
        itemId: first.item.id,
        baseRevisionId: first.revision.id,
        document: {
          ...first.revision.document,
          blocks:
            partial === 'heading'
              ? [{ ...heading('other-heading'), props: { text: { nl: 'Kop', en: 'Heading' } } }]
              : [signup('other-form', formA)],
        },
      });
      await invoker.run(useCases.publishItem, adminOf(tenantA), {
        itemId: first.item.id,
        revisionId: second.revision.id,
        locale: 'en',
      });
      const found = await invoker.run(useCases.findItems, adminOf(tenantA), {
        blockType: 'heading',
        ref: { type: 'form', id: formA },
        live: true,
      });
      expect(found.matches.find((m) => m.itemId === first.item.id)?.blockIds.sort()).toEqual([
        'match-form',
        'match-heading',
      ]);
    }
  );

  it('finds draft and live use apart, and counts live references', async () => {
    // Live without the form, draft with it.
    const draftOnly = await page('find-draft', [heading('h')]);
    await invoker.run(useCases.publishItem, adminOf(tenantA), {
      itemId: draftOnly.item.id,
      revisionId: draftOnly.revision.id,
      locale: 'nl',
    });
    await invoker.run(useCases.insertBlock, adminOf(tenantA), {
      itemId: draftOnly.item.id,
      baseRevisionId: draftOnly.revision.id,
      block: signup('f', formA),
      place: { at: 'end' },
    });
    // Live with the form, draft without it.
    const liveOnly = await page('find-live', [signup('f', formA)]);
    await invoker.run(useCases.publishItem, adminOf(tenantA), {
      itemId: liveOnly.item.id,
      revisionId: liveOnly.revision.id,
      locale: 'nl',
    });
    await invoker.run(useCases.removeBlock, adminOf(tenantA), {
      itemId: liveOnly.item.id,
      baseRevisionId: liveOnly.revision.id,
      blockId: 'f',
    });
    const mine = [draftOnly.item.id, liveOnly.item.id];
    const found = async (input: object) =>
      (
        await invoker.run(useCases.findItems, adminOf(tenantA), { limit: 100, ...input } as never)
      ).matches
        .filter((m) => mine.includes(m.itemId))
        .map((m) => [m.itemId, m.blockIds]);
    const ref = { type: 'form', id: formA };
    expect(await found({ ref })).toEqual([[draftOnly.item.id, ['f']]]);
    expect(await found({ ref, live: true })).toEqual([[liveOnly.item.id, ['f']]]);
    expect(await found({ blockType: 'signup-form' })).toEqual([[draftOnly.item.id, ['f']]]);
    expect(await found({ blockType: 'signup-form', live: true })).toEqual([
      [liveOnly.item.id, ['f']],
    ]);
    // Another tenant's form id finds nothing here, and B cannot find A's use of A's form.
    expect(await found({ ref: { type: 'form', id: formB } })).toEqual([]);
    expect(
      (
        await invoker.run(useCases.findItems, adminOf(tenantB), {
          ref: { type: 'form', id: formA },
        })
      ).items
    ).toEqual([]);

    const live = (p: Principal, id: string) =>
      uow.run(p, (ctx) => ctx.content.liveReferences({ type: 'form', id }));
    const before = await live(adminOf(tenantA), formA);
    expect(before).toBeGreaterThanOrEqual(1);
    await invoker.run(useCases.unpublishItem, adminOf(tenantA), {
      itemId: liveOnly.item.id,
      locale: 'nl',
    });
    expect(await live(adminOf(tenantA), formA)).toBe(before - 1);
    expect(await live(adminOf(tenantB), formA)).toBe(0);
  });

  it('inserts a pattern as one revision with its references, and never across tenants', async () => {
    const pattern = await invoker.run(useCases.createPattern, adminOf(tenantA), {
      name: { nl: `Oproep ${run}` },
      intendedType: 'page',
      blocks: [{ ...heading('kop'), name: { nl: 'Kop' } }, signup('form', formA)] as never,
    });
    const created = await page('pattern-insert', [heading('a'), heading('b')]);
    const target = { itemId: created.item.id, baseRevisionId: created.revision.id };
    const out = await invoker.run(useCases.insertPattern, adminOf(tenantA), {
      ...target,
      patternId: pattern.id,
      place: { before: 'b' },
    });
    const blocks = out.revision.document.blocks;
    expect(blocks.map((b) => b.type)).toEqual(['heading', 'heading', 'signup-form', 'heading']);
    expect(blocks[1]!.name).toEqual({ nl: 'Kop' });
    expect(out.created).toEqual([blocks[1]!.id, blocks[2]!.id]);
    expect((await refsOf(out.revision.id)).sort(byRow)).toEqual(expected(out.revision));
    // Tenant B cannot reach A's pattern, not even into A's item id.
    const other = await page('pattern-insert-b', [heading('a')], adminOf(tenantB));
    await expect(
      invoker.run(useCases.insertPattern, adminOf(tenantB), {
        itemId: other.item.id,
        baseRevisionId: other.revision.id,
        patternId: pattern.id,
        place: { at: 'end' },
      })
    ).rejects.toMatchObject({ code: 'not_found' });
    await expect(
      invoker.run(useCases.insertPattern, adminOf(tenantB), {
        ...target,
        baseRevisionId: out.revision.id,
        patternId: pattern.id,
        place: { at: 'end' },
      })
    ).rejects.toMatchObject({ code: 'not_found' });
    // Nor delete it; A deletes it, and the copies already inserted stay.
    await expect(
      invoker.run(useCases.deletePattern, adminOf(tenantB), { patternId: pattern.id })
    ).rejects.toMatchObject({ code: 'not_found' });
    await invoker.run(useCases.deletePattern, adminOf(tenantA), { patternId: pattern.id });
    await expect(
      invoker.run(useCases.getPattern, adminOf(tenantA), { patternId: pattern.id })
    ).rejects.toMatchObject({ code: 'not_found' });
    const kept = await invoker.run(useCases.getItem, adminOf(tenantA), { itemId: target.itemId });
    expect(kept.revision.document.blocks).toHaveLength(4);
  });
});
