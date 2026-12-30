// Asking where to crop an image, and a site's consent to the processor that looks. Both are apart
// from the text tasks because the processor is another one: a site that lets a language model read
// its articles has not agreed to face detection, and the other way round (ADR 021 rule 4).
//
// Only public images of public documents, whatever `allowRestricted` says: that choice was made
// for text. Rejected: reading the consent for text as consent for both.

import { z } from 'zod';
import { defineUseCase } from '../registry.js';
import { Uuid, exampleId } from '../util/ids.js';
import { BaseUpdatedAt, updateEntity } from '../content/entities.js';
import { notFound } from '../errors.js';
import {
  FramingPlace,
  framedPortrait,
  framingSource,
  portraitSource,
  unseeable,
  type FramingSource,
} from './framing.js';
import { SettingsView } from './model.js';
import type { TransactionContext } from '../ports.js';
import {
  assistGate,
  findSuggestion,
  gateFor,
  queueSuggestion,
  refuse,
  settingsView,
} from './service.js';
import './ports.js';

export const updateVisionConsent = defineUseCase({
  name: 'assist.vision.update',
  kind: 'command',
  description:
    'Consent to the named processor looking at public images to propose a crop; null withdraws it.',
  requires: 'tenant:admin',
  actors: ['operator'],
  input: z.strictObject({ consentedProvider: z.string().min(1).nullable() }),
  output: SettingsView,
  examples: [{ input: { consentedProvider: null } }],
  async handler(ctx, { consentedProvider: provider }) {
    if (provider !== null && provider !== ctx.visionProviderLabel)
      refuse('invalid_input', 'consent-required');
    const { actor } = ctx.principal;
    await ctx.assist.saveVisionConsent(
      provider === null
        ? null
        : {
            provider,
            by: actor.kind === 'operator' ? actor.operatorId : null,
            at: ctx.clock.now(),
          }
    );
    return settingsView(ctx, await ctx.assist.settings());
  },
});

/** The image to look at: one the place crops, public and still there. */
async function seeableImage(ctx: TransactionContext, source: FramingSource): Promise<string> {
  if (!source.ok) return refuse('invalid_input', source.issue);
  const issue = unseeable(await ctx.media.get(source.mediaId));
  return issue ? refuse('invalid_input', issue) : source.mediaId;
}

export const suggestFraming = defineUseCase({
  name: 'assist.framing.suggest',
  kind: 'command',
  description:
    'Queue a crop proposal for the header image (hero) or the featured image of a public item. The proposal frames narrow and wide screens so that every face keeps its room, or shows the whole image.',
  requires: 'ai:assist',
  consumes: 'ai.monthly_max',
  input: z.strictObject({ itemId: Uuid, baseRevisionId: Uuid, place: FramingPlace }),
  output: z.object({ suggestionId: Uuid, status: z.literal('pending') }),
  examples: [{ input: { itemId: exampleId(1), baseRevisionId: exampleId(1), place: 'featured' } }],
  async handler(ctx, input) {
    const { now, item, revision, provider } = await assistGate(ctx, input, 'vision');
    const doc = revision.document;
    if (doc.access.level !== 'public') refuse('invalid_input', 'framing-restricted');
    await seeableImage(ctx, framingSource(doc, input.place));
    return queueSuggestion(ctx, now, {
      itemId: item.id,
      baseRevisionId: input.baseRevisionId,
      task: 'framing',
      blockId: input.place,
      sourceBlockIds: [],
      locale: doc.defaultLocale,
      provider,
    });
  },
});

// A person has no revisions, so both ends differ from an item's: the proposal is tied to the
// portrait it was asked for, and accepting it writes the person on the stamp the operator read,
// like `content.person.update`. Rejected: a person as a second kind of target of
// `assist.framing.suggest`, whose base revision and place would then mean nothing half the time.
export const suggestPortrait = defineUseCase({
  name: 'assist.portrait.suggest',
  kind: 'command',
  description:
    'Queue a crop proposal for the portrait on a person’s card, so that the face keeps its room, or the whole image. Accept it with assist.portrait.accept.',
  requires: 'ai:assist',
  consumes: 'ai.monthly_max',
  input: z.strictObject({ personId: Uuid }),
  output: z.object({ suggestionId: Uuid, status: z.literal('pending') }),
  examples: [{ input: { personId: exampleId(1) } }],
  async handler(ctx, { personId }) {
    const { now, person, provider } = await gateFor(ctx, 'vision', async () => {
      const person = await ctx.authors.get(personId);
      if (!person) throw notFound('person');
      return { person };
    });
    return queueSuggestion(ctx, now, {
      personId: person.id,
      task: 'framing',
      blockId: await seeableImage(ctx, portraitSource(person)),
      sourceBlockIds: [],
      // A crop has no language, and a person no default one.
      locale: 'und',
      provider,
    });
  },
});

export const acceptPortrait = defineUseCase({
  name: 'assist.portrait.accept',
  kind: 'command',
  description:
    'Accept a crop proposal for a person’s portrait as proposed. baseUpdatedAt is the updatedAt you read: when the person changed since, it fails with conflict naming when. The card shows the crop at once.',
  requires: 'content:write',
  actors: ['operator'],
  input: z.strictObject({ suggestionId: Uuid, baseUpdatedAt: BaseUpdatedAt }),
  output: z.object({ personId: Uuid, updatedAt: z.string().datetime() }),
  examples: [{ input: { suggestionId: exampleId(1), baseUpdatedAt: '2026-11-01T09:00:00.000Z' } }],
  async handler(ctx, { suggestionId, baseUpdatedAt }) {
    const row = await findSuggestion(ctx, suggestionId);
    if (row.personId === null) throw notFound('person');
    if (row.status !== 'ready') refuse('conflict', 'not-ready');
    const person = await updateEntity(
      ctx,
      ctx.authors,
      'person',
      row.personId,
      baseUpdatedAt,
      (current, updatedAt) => {
        const imagePlacement = framedPortrait(current, row);
        if (!imagePlacement) return refuse('conflict', 'stale');
        return { ...current, imagePlacement, updatedAt };
      }
    );
    if (!(await ctx.assist.decide(row.id, 'accepted', ctx.clock.now())))
      refuse('conflict', 'not-ready');
    return { personId: person.id, updatedAt: person.updatedAt };
  },
});
