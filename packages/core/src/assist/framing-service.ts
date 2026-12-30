// Asking where to crop an image, and a site's consent to the processor that looks. Both are apart
// from the text tasks because the processor is another one: a site that lets a language model read
// its articles has not agreed to face detection, and the other way round (ADR 021 rule 4).
//
// Only public images of public documents, whatever `allowRestricted` says: that choice was made
// for text. Rejected: reading the consent for text as consent for both.

import { z } from 'zod';
import { defineUseCase } from '../registry.js';
import { Uuid, exampleId } from '../util/ids.js';
import { FramingPlace, framingSource } from './framing.js';
import { SettingsView } from './model.js';
import { assistGate, queueSuggestion, refuse, settingsView } from './service.js';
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
    const source = framingSource(doc, input.place);
    if (!source.ok) return refuse('invalid_input', source.issue);
    const media = await ctx.media.get(source.mediaId);
    if (!media || media.deletedAt || media.kind !== 'image')
      return refuse('invalid_input', 'framing-image');
    if (media.access !== 'public') refuse('invalid_input', 'framing-restricted');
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
