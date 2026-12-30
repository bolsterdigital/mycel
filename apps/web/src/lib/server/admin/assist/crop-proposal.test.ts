// Where a crop can be asked for, on the real registry: a link that core would refuse is a dead end
// on the edit screen, and one that is missing hides the feature without a word.
import { describe, expect, it } from 'vitest';
import {
  ContentDocument,
  Invoker,
  OWN_DETECTOR,
  UseCaseError,
  buildRegistry,
  useCases,
  type Capability,
} from '@mycel/core';
import { MemoryUnitOfWork, principal } from '@mycel/core/testing';
import { ui } from '../../../../i18n/index.js';
import { processorName } from '../../../admin/assist/processor.js';
import { cropFailure, cropLinkOf, cropLinksOf } from './crop-proposal.js';

const ITEM = '01900000-0000-7000-8000-00000000c001';
const PERSON = '01900000-0000-7000-8000-00000000c002';
const operator = (capabilities?: Capability[]) =>
  principal({
    actor: { kind: 'operator', operatorId: '01900000-0000-7000-8000-00000000a001' },
    ...(capabilities ? { capabilities } : {}),
  });

async function site(consent = true) {
  const uow = new MemoryUnitOfWork({ visionProviderLabel: 'Eyes' });
  const invoker = new Invoker(buildRegistry(), uow);
  const upload = (access: 'public' | 'restricted') =>
    invoker.run(useCases.uploadMedia, operator(), {
      ...useCases.uploadMedia.examples[0]!.input,
      access,
    });
  if (consent)
    await invoker.run(useCases.updateVisionConsent, operator(), { consentedProvider: 'Eyes' });
  return { invoker, open: (await upload('public')).id, closed: (await upload('restricted')).id };
}
const page = (heroImageId: string, more: object = {}) =>
  ContentDocument.parse({
    type: 'page',
    defaultLocale: 'nl',
    locales: ['nl'],
    title: { nl: 'Pagina' },
    heroImageId,
    presentation: { header: 'cover' },
    blocks: [],
    ...more,
  });

describe('where a crop can be asked for', () => {
  it('is each place that crops a public image of a public document', async () => {
    const { invoker, open, closed } = await site();
    const links = (doc: ContentDocument, who = operator()) =>
      cropLinksOf(invoker, who, 'probe', ITEM, doc);
    const at = (place: string) => `/admin/probe/content/${ITEM}/assist/crop?place=${place}`;
    expect(await links(page(open))).toEqual({ hero: at('hero'), featured: at('featured') });
    // A standard header shows its image whole; the card still crops it.
    expect(await links(page(open, { presentation: { header: 'standard' } }))).toEqual({
      featured: at('featured'),
    });
    expect(await links(page(closed))).toEqual({});
    expect(await links(page(ITEM))).toEqual({});
    expect(await links(page(open), operator(['content:read', 'content:write']))).toEqual({});
  });

  it('is nowhere without the consent for images', async () => {
    const { invoker, open } = await site(false);
    expect(await cropLinksOf(invoker, operator(), 'probe', ITEM, page(open))).toEqual({});
  });

  it('is the portrait of a person and never the logo of an organisation', async () => {
    const { invoker, open } = await site();
    const link = (kind: 'person' | 'organisation', imageId?: string) =>
      cropLinkOf(invoker, operator(), 'probe', { id: PERSON, kind, imageId });
    expect(await link('person', open)).toBe(`/admin/probe/people/${PERSON}/crop`);
    expect(await link('organisation', open)).toBeUndefined();
    expect(await link('person')).toBeUndefined();
  });
});

it('words the detector of the image per language and leaves another name alone', () => {
  expect(processorName(ui('nl'), OWN_DETECTOR)).toBe('YuNet (op deze server)');
  expect(processorName(ui('en'), OWN_DETECTOR)).toBe(OWN_DETECTOR);
  expect(processorName(ui('nl'), 'Eyes')).toBe('Eyes');
});

it('tells a changed source from a limit and from an image that cannot be cropped', () => {
  const problem = (code: ConstructorParameters<typeof UseCaseError>[0]) =>
    cropFailure(new UseCaseError(code, 'no')).problem;
  expect(problem('conflict')).toBe('admin.assist.stale');
  expect(problem('limit_exceeded')).toBe('admin.assist.error.limit_exceeded');
  expect(problem('invalid_input')).toBe('admin.assist.error.crop');
});
