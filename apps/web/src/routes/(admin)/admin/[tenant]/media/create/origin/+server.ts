// After the upload of an image made from a photo in Media: the new item gets that photo's maker,
// source and licence. The browser names the two items and the server reads the origin itself, so
// the page cannot credit someone else by accident; both ids live in the operator's own site.
// A step of its own, because the upload route takes a file only; it may be repeated.
// Rejected: the credit as fields of the upload, a second contract for the one route every script
// uploads through.
import { isUuid, useCases } from '@mycel/core';
import { json } from '@sveltejs/kit';
import { requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { mayMakeImages } from '#lib/server/admin/media/image-creator.js';
import { imageSource, originOf } from '#lib/server/admin/media/image-source.js';
import { refusalOf, refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import { langOf, ui } from '../../../../../../../i18n/index.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, url, params, request }) => {
  const { principal } = await requireTenantPrincipal(locals, url, params.tenant);
  if (!mayMakeImages(principal)) refuse(403);
  const t = ui(langOf(locals));
  const data = await request.formData();
  const id = String(data.get('id') ?? '');
  const from = String(data.get('source') ?? '');
  const gone = () => json({ error: t('admin.imageEditor.source.gone') }, { status: 404 });
  if (!isUuid(id) || !isUuid(from) || id === from) return gone();
  const { invoker } = runtime();
  try {
    const photo = await invoker.run(useCases.getMedia, principal, { id: from });
    const source = imageSource(photo);
    if (!source.ok) return json({ error: t(source.error) }, { status: 422 });
    if (source.confirm && data.get('confirmed') !== 'yes')
      return json({ error: t('admin.imageEditor.source.unconfirmed') }, { status: 422 });
    await invoker.run(useCases.updateMedia, principal, { id, ...originOf(photo) });
  } catch (e) {
    if (refusalOf(e).code === 'not_found') return gone();
    throw e;
  }
  return json({ id });
};
