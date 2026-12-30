// Runs one crop proposal: read under the site's rows, look outside any transaction, store the
// decision. The faces live in this function only: neither the row nor the log holds a rectangle,
// a count or a score, just the crop that follows from them.
//
// Consent, entitlement and both access levels are read again here, because each can change between
// the request and the run. Rejected: a branch in `runAssistSuggestion`, whose every task hands
// text to a `TextModel` under the other consent.

import { active, entitled } from '../entitlements/guards.js';
import type { TenantAccess } from '../entitlements/model.js';
import { mediaKey, variantFile } from '../media/model.js';
import type { TransactionContext, UnitOfWork } from '../ports.js';
import { systemPrincipal } from '../principal.js';
import { errorMessage } from '../util/log.js';
import {
  FramingPlace,
  framingSource,
  portraitSource,
  proposeFraming,
  unseeable,
  type FramingResult,
  type FramingSource,
} from './framing.js';
import { PENDING_TIMEOUT_MS } from './model.js';
import type { AssistSuggestion, ModelFailure, SeenPicture, VisionModel } from './ports.js';

/** The longest edge of a picture handed to the model. */
export const VISION_MAX_EDGE = 1024;
const RETRY_MS = 30_000;

/** The image the row was asked for, if it is still the one shown to everybody; else null. */
async function currentSource(
  ctx: TransactionContext,
  row: AssistSuggestion
): Promise<FramingSource | null> {
  if (row.personId !== null) {
    const person = await ctx.authors.get(row.personId);
    const source = person && portraitSource(person);
    return source?.ok && source.mediaId === row.blockId ? source : null;
  }
  const item = await ctx.content.get(row.itemId);
  if (item?.latestRevisionId !== row.baseRevisionId) return null;
  const doc = (await ctx.content.revision(item.id, row.baseRevisionId))?.document;
  return doc?.access.level === 'public'
    ? framingSource(doc, FramingPlace.parse(row.blockId))
    : null;
}

export async function runFramingSuggestion(options: {
  uow: UnitOfWork;
  model: VisionModel | null;
  tenantId: string;
  suggestionId: string;
  attempts: number;
  now: () => Date;
  access?: TenantAccess;
}): Promise<{ next?: Date }> {
  const started = performance.now();
  const { uow, model, tenantId, suggestionId, now } = options;
  const principal = systemPrincipal(tenantId, 'jobs:assist.framing', options.access);

  const source = await uow.run(principal, async (ctx) => {
    const row = await ctx.assist.get(suggestionId);
    if (!row || row.status !== 'pending' || row.task !== 'framing') return null;
    const failed = (failure: ModelFailure) => ({ row, failure });
    if (now().getTime() - row.createdAt.getTime() > PENDING_TIMEOUT_MS) return failed('timeout');
    const { vision } = await ctx.assist.settings();
    if (
      vision?.provider !== row.provider ||
      ctx.visionProviderLabel !== row.provider ||
      !entitled(ctx.principal, 'ai.assist') ||
      !active(ctx.principal)
    )
      return failed('rejected');
    const framed = await currentSource(ctx, row);
    const media = framed?.ok ? await ctx.media.get(framed.mediaId) : null;
    if (!framed?.ok || !media || unseeable(media)) return failed('rejected');
    const variant = media.variants
      .filter(
        (v) =>
          v.format === 'webp' &&
          /^w\d/.test(v.name) &&
          v.width !== null &&
          v.height !== null &&
          Math.max(v.width, v.height) <= VISION_MAX_EDGE
      )
      .sort((a, b) => b.width! - a.width!)[0];
    const bytes =
      variant && (await ctx.blobs.get(mediaKey(tenantId, media.id, variantFile(variant))));
    return { row, layout: framed.layout, bytes: bytes ?? null };
  });
  if (!source) return {};

  let failure: ModelFailure | null = 'failure' in source ? source.failure : null;
  let value: FramingResult | null = null;
  let outcome = 'ready';
  let broken: string | undefined;
  if ('layout' in source) {
    let seen: SeenPicture | null = null;
    if (!source.bytes) seen = { kind: 'gave-up', reason: 'unreadable' };
    else
      try {
        seen = (await model?.look({ bytes: source.bytes })) ?? null;
      } catch (error) {
        // About the installation, never about the picture: that is a `gave-up`.
        broken = errorMessage(error);
      }
    if (!seen) failure = 'unavailable';
    else if (seen.kind === 'gave-up') {
      outcome = seen.reason;
      value = { narrow: { mode: 'full' }, wide: { mode: 'full' } };
    } else value = proposeFraming(seen, source.layout);
  }
  if (failure === 'unavailable' && options.attempts < 2)
    return { next: new Date(now().getTime() + RETRY_MS) };

  await uow.run(principal, async (ctx) => {
    const changed = await ctx.assist.complete(suggestionId, {
      status: failure ? 'failed' : 'ready',
      value: value && JSON.stringify(value),
      failure,
      model: failure ? null : (model?.describe().model ?? null),
      updatedAt: now(),
    });
    if (changed)
      ctx.log.info('assist.framing.finished', {
        suggestionId,
        provider: source.row.provider,
        outcome: failure ?? outcome,
        ...(broken ? { error: broken } : {}),
        durationMs: Math.round(performance.now() - started),
      });
  });
  return {};
}
