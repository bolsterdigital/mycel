// A crop proposal across the job boundary: who may ask, what the model sees, what is kept, and
// that nothing reaches a visitor until an operator accepts it and publishes. The rule itself is
// measured on labelled photos (docs/reference/assist.md); here are its edges.

import { describe, expect, it } from 'vitest';
import { DEFAULT_ACCESS, DEFAULT_ENTITLEMENTS } from '../entitlements/model.js';
import { Invoker } from '../invoke.js';
import { EXAMPLE_PNG } from '../media/service.js';
import type { Principal } from '../principal.js';
import { buildRegistry, useCases } from '../use-cases.js';
import {
  FakeVisionModel,
  MemoryLogger,
  MemoryUnitOfWork,
  TENANT,
  principal,
} from '../testing/index.js';
import { runFramingSuggestion } from './framing-worker.js';
import { proposeFraming } from './framing.js';
import type { FaceRegion } from './ports.js';

const operator = principal({
  actor: { kind: 'operator', operatorId: '01900000-0000-7000-8000-00000000a001' },
  capabilities: ['tenant:admin', 'content:read', 'content:write', 'content:publish', 'ai:assist'],
});
const agent: Principal = { ...operator, actor: { kind: 'agent', sessionId: 's', keyId: 'k' } };
const WHOLE = { mode: 'full' };

const face = (over: Partial<FaceRegion> = {}): FaceRegion => ({
  ...{ x: 440, y: 130, width: 80, height: 100, eyeY: 170, score: 0.95 },
  ...over,
});
const look = (faces: FaceRegion[], width = 960, height = 720) =>
  proposeFraming({ width, height, faces }, 'compact');

describe('the framing rule', () => {
  it('keeps the head of a portrait in every frame it crops', () => {
    // 960 x 720 in 16:9 shows 540 of 720 rows: the eyes at a third would start above the picture.
    expect(look([face()]).narrow).toEqual({ mode: 'manual', point: { x: 0.5, y: 0 } });
    // Lower in the picture the eyes land on a third: 480 - 180 = 300, clipped to the 180 to spare.
    expect(look([face({ y: 440, eyeY: 480 })]).narrow).toEqual({
      mode: 'manual',
      point: { x: 0.5, y: 1 },
    });
  });

  it.each([
    ['no face', []],
    ['an uncertain face beside a certain one', [face(), face({ x: 100, score: 0.6 })]],
    ['a score that is no number', [face({ score: NaN })]],
    ['a group that does not fit', [face({ y: 100 }), face({ y: 600, eyeY: 640 })]],
  ])('shows the whole image for %s', (_what, faces) => {
    expect(look(faces)).toMatchObject({ narrow: WHOLE });
  });

  it('shows the whole image when a crop would lose more than a quarter of it', () => {
    expect(proposeFraming({ width: 960, height: 720, faces: [face()] }, 'cover').narrow).toEqual(
      WHOLE
    );
  });
});

async function setup({ access = 'public', header = 'cover' as 'cover' | 'standard' } = {}) {
  const log = new MemoryLogger();
  const uow = new MemoryUnitOfWork({
    assistProviderLabel: 'Fake model',
    visionProviderLabel: 'Fake vision',
    log,
  });
  const invoker = new Invoker(buildRegistry(), uow);
  const model = new FakeVisionModel();
  const media = await invoker.run(useCases.uploadMedia, operator, {
    filename: 'secret-name.png',
    contentType: 'image/png',
    bytes: EXAMPLE_PNG,
  });
  // A picture of 960 x 720 with a face low in it: the memory processor makes no real variants.
  const stored = uow.store.for(TENANT).media.get(media.id)!;
  const variant = (width: number, height: number) => ({
    ...{ name: `w${width}`, format: 'webp' as const, width, height, bytes: 3 },
  });
  stored.variants = [variant(1280, 960), variant(960, 720), variant(320, 240)];
  for (const { width } of stored.variants)
    await uow.run(operator, (ctx) =>
      ctx.blobs.put(
        `tenants/${TENANT}/media/${media.id}/w${width}.webp`,
        new Uint8Array([width! / 320]),
        { contentType: 'image/webp' }
      )
    );
  model.answer = {
    ...{ kind: 'seen', width: 960, height: 720 },
    faces: [face({ y: 380, eyeY: 420 })],
  };
  const created = await invoker.run(useCases.createItem, operator, {
    slug: 'portrait',
    document: {
      type: 'page',
      title: { nl: 'Private title' },
      defaultLocale: 'nl',
      locales: ['nl'],
      heroImageId: media.id,
      presentation: { header },
      access: { level: access === 'public' ? 'public' : 'members' },
      blocks: [],
    } as never,
  });
  const consent = (consentedProvider: string | null) =>
    invoker.run(useCases.updateVisionConsent, operator, { consentedProvider });
  await consent('Fake vision');
  const suggest = (place: 'hero' | 'featured' = 'featured', as: Principal = operator) =>
    invoker.run(useCases.suggestFraming, as, {
      itemId: created.item.id,
      baseRevisionId: created.revision.id,
      place,
    });
  const run = (suggestionId: string, over: object = {}) =>
    runFramingSuggestion({
      ...{ uow, model, tenantId: TENANT, suggestionId, attempts: 2, now: () => uow.clock.now() },
      ...over,
    });
  const read = (suggestionId: string) =>
    invoker.run(useCases.getSuggestion, operator, { suggestionId });
  const accept = (suggestionId: string, value?: string, as: Principal = operator) =>
    invoker.run(useCases.acceptSuggestion, as, {
      ...{ suggestionId, baseRevisionId: created.revision.id },
      ...(value === undefined ? {} : { value }),
    });
  const item = () => invoker.run(useCases.getItem, operator, { itemId: created.item.id });
  return {
    uow,
    invoker,
    model,
    media,
    stored,
    created,
    consent,
    suggest,
    run,
    read,
    accept,
    item,
    log,
  };
}

const refused = (issue: string, code = 'invalid_input') => ({
  code,
  issues: [{ message: `assist.error.${issue}` }],
});

describe('asking for a crop', () => {
  it('needs the consent for images, whatever the site agreed to for its texts', async () => {
    const { invoker, consent, suggest } = await setup();
    await consent(null);
    await invoker.run(useCases.updateAssistSettings, operator, {
      ...{ enabled: true, allowRestricted: true, consentedProvider: 'Fake model' },
    });
    await expect(suggest()).rejects.toMatchObject(refused('consent-required'));
    await expect(consent('Another processor')).rejects.toMatchObject(refused('consent-required'));
    await consent('Fake vision');
    await invoker.run(useCases.updateAssistSettings, operator, {
      ...{ enabled: false, allowRestricted: false, consentedProvider: null },
    });
    // Saving the text settings leaves the consent for images as it was, and the other way round.
    expect(await invoker.run(useCases.getAssistSettings, operator, {})).toMatchObject({
      enabled: false,
      vision: { provider: 'Fake vision', consentedProvider: 'Fake vision' },
    });
    await expect(suggest()).resolves.toMatchObject({ status: 'pending' });
  });

  it('is only for public images of public documents, in a place that crops', async () => {
    const restricted = await setup({ access: 'members' });
    await expect(restricted.suggest()).rejects.toMatchObject(refused('framing-restricted'));
    const { stored, suggest } = await setup({ header: 'standard' });
    await expect(suggest('hero')).rejects.toMatchObject(refused('framing-whole'));
    stored.access = 'restricted';
    await expect(suggest()).rejects.toMatchObject(refused('framing-restricted'));
  });

  it('lets an agent ask but only an operator consent and accept', async () => {
    const { invoker, suggest, run, accept } = await setup();
    const { suggestionId } = await suggest('featured', agent);
    await run(suggestionId);
    await expect(accept(suggestionId, undefined, agent)).rejects.toMatchObject({
      code: 'forbidden',
    });
    await expect(
      invoker.run(useCases.updateVisionConsent, agent, { consentedProvider: null })
    ).rejects.toMatchObject({ code: 'forbidden' });
  });
});

describe('running it', () => {
  it('hands over one bounded variant and keeps the crop alone', async () => {
    const { model, suggest, run, read, log } = await setup();
    const { suggestionId } = await suggest();
    await run(suggestionId);
    expect(model.requests).toEqual([new Uint8Array([3])]);
    const row = await read(suggestionId);
    expect(row).toMatchObject({ status: 'ready', model: 'fake-faces', blockId: 'featured' });
    expect(Object.keys(JSON.parse(row.value!))).toEqual(['narrow', 'wide']);
    const line = log.lines.find((l) => l.message === 'assist.framing.finished')!;
    expect(Object.keys(line.fields ?? {}).sort()).toEqual([
      ...['durationMs', 'outcome', 'provider', 'suggestionId'],
    ]);
  });

  it.each(['unreadable', 'timeout', 'memory'] as const)(
    'proposes the whole image when the model gives up: %s',
    async (reason) => {
      const { model, suggest, run, read } = await setup();
      model.answer = { kind: 'gave-up', reason };
      const { suggestionId } = await suggest();
      expect(await run(suggestionId, { attempts: 1 })).toEqual({});
      const { status, value } = await read(suggestionId);
      expect([status, JSON.parse(value!)]).toEqual(['ready', { narrow: WHOLE, wide: WHOLE }]);
    }
  );

  it('tries a model that cannot run once more and then fails, with the reason in the log', async () => {
    const { model, suggest, run, read, log } = await setup();
    model.answer = new Error('the sandbox did not start');
    const { suggestionId } = await suggest();
    expect(await run(suggestionId, { attempts: 1 })).toHaveProperty('next');
    expect((await read(suggestionId)).status).toBe('pending');
    await run(suggestionId);
    expect(await read(suggestionId)).toMatchObject({ status: 'failed', failure: 'unavailable' });
    expect(log.lines.at(-1)?.fields).toMatchObject({ error: 'the sandbox did not start' });
  });

  it.each([
    [
      'withdrawn consent',
      async (s: Awaited<ReturnType<typeof setup>>) => void (await s.consent(null)),
    ],
    ['an image that became restricted', async (s) => void (s.stored.access = 'restricted')],
    ['a deleted image', async (s) => void (s.stored.deletedAt = new Date())],
    [
      'a newer revision',
      async (s) => {
        await s.invoker.run(useCases.updateItem, operator, {
          itemId: s.created.item.id,
          baseRevisionId: s.created.revision.id,
          document: { ...s.created.revision.document, title: { nl: 'Newer' } },
        });
      },
    ],
  ] as [string, (s: Awaited<ReturnType<typeof setup>>) => Promise<void>][])(
    'does not look after %s',
    async (_what, change) => {
      const s = await setup();
      const { suggestionId } = await s.suggest();
      await change(s);
      await s.run(suggestionId);
      expect(s.model.requests).toEqual([]);
      expect(await s.read(suggestionId)).toMatchObject({ status: 'failed', failure: 'rejected' });
    }
  );

  it('does not look for a site without the entitlement or that is suspended', async () => {
    for (const access of [
      { ...DEFAULT_ACCESS, entitlements: { ...DEFAULT_ENTITLEMENTS, 'ai.assist': false } },
      { ...DEFAULT_ACCESS, status: 'suspended' as const },
    ]) {
      const { model, suggest, run, read } = await setup();
      const { suggestionId } = await suggest();
      await run(suggestionId, { access });
      expect(model.requests).toEqual([]);
      expect((await read(suggestionId)).failure).toBe('rejected');
    }
  });
});

describe('accepting it', () => {
  it('writes the crop to a new draft revision and leaves the publication alone', async () => {
    const { suggest, run, read, accept, item, media, created } = await setup();
    const { suggestionId } = await suggest();
    await run(suggestionId);
    expect((await item()).revision.id).toBe(created.revision.id);
    const value = JSON.parse((await read(suggestionId)).value!);
    expect(value.narrow.mode).toBe('manual');
    await expect(
      accept(suggestionId, JSON.stringify({ ...value, wide: WHOLE }))
    ).rejects.toMatchObject(refused('framing-value'));
    await accept(suggestionId);
    const after = await item();
    expect(after.revision.document.featuredPlacement).toEqual({ mediaId: media.id, ...value });
    expect(after.revision.document.heroPlacement).toBeUndefined();
    expect(after.revision.provenance).toMatchObject({ task: 'framing', model: 'fake-faces' });
    expect(after.item.publication).toEqual(created.item.publication);
    expect(await read(suggestionId)).toMatchObject({ status: 'accepted', value: null });
  });
});
