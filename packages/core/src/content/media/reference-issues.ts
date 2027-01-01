// What a media slot takes: an image, a document or a sound of this tenant that exists and is not
// deleted. One rule per kind for blocks, a document's own images and the site's default image.
// Apart from `content/service.ts`, which stands at its size ceiling and calls these on every save.
// Rejected: one function with the kind as a parameter, whose message would be built from it.
import type { Issue } from '../../errors.js';
import type { TransactionContext } from '../../ports.js';
import '../../media/ports.js';

/** A document slot's rule, next to the image rule: exists, not deleted, a document. */
export async function documentIssue(
  ctx: TransactionContext,
  mediaId: string,
  path: string
): Promise<Issue | null> {
  const media = await ctx.media.get(mediaId);
  if (!media || media.deletedAt)
    return { path, message: 'content.reference.media-unknown', params: { id: mediaId } };
  if (media.kind !== 'document')
    return { path, message: 'content.reference.media-not-document', params: { id: mediaId } };
  return null;
}

/** A sound slot's rule, the same again: exists, not deleted, audio. */
export async function audioIssue(
  ctx: TransactionContext,
  mediaId: string,
  path: string
): Promise<Issue | null> {
  const media = await ctx.media.get(mediaId);
  if (!media || media.deletedAt)
    return { path, message: 'content.reference.media-unknown', params: { id: mediaId } };
  if (media.kind !== 'audio')
    return { path, message: 'content.reference.media-not-audio', params: { id: mediaId } };
  return null;
}

/**
 * An image reference must exist, not be deleted and be an image: one rule for blocks, slots and
 * the site's default image (`site.image.update`).
 */
export async function imageIssue(
  ctx: TransactionContext,
  mediaId: string,
  path: string
): Promise<Issue | null> {
  const media = await ctx.media.get(mediaId);
  if (!media || media.deletedAt)
    return { path, message: 'content.reference.media-unknown', params: { id: mediaId } };
  if (media.kind !== 'image')
    return { path, message: 'content.reference.media-not-image', params: { id: mediaId } };
  return null;
}
