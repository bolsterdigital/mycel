// The photo an editor picked for an image, as the page needs it: where its pixels are and who made
// it, or why it may not be used (image-source.ts). `media.get` runs in the operator's own site, so
// an id of another site is a 404 like any unknown one.
import { isUuid, useCases } from '@mycel/core';
import { json } from '@sveltejs/kit';
import { requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { mayMakeImages } from '#lib/server/admin/media/image-creator.js';
import { imageSource } from '#lib/server/admin/media/image-source.js';
import { PRIVATE_NO_STORE } from '#lib/server/http/http-cache.js';
import { refusalOf, refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import { langOf, ui } from '../../../../../../../i18n/index.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals, url, params }) => {
  const { principal, tenant } = await requireTenantPrincipal(locals, url, params.tenant);
  if (!mayMakeImages(principal)) refuse(403);
  const t = ui(langOf(locals));
  const headers = { 'cache-control': PRIVATE_NO_STORE };
  const id = url.searchParams.get('id') ?? '';
  const gone = () => json({ error: t('admin.imageEditor.source.gone') }, { status: 404, headers });
  if (!isUuid(id)) return gone();
  let media;
  try {
    media = await runtime().invoker.run(useCases.getMedia, principal, { id });
  } catch (e) {
    if (refusalOf(e).code === 'not_found') return gone();
    throw e;
  }
  const source = imageSource(media);
  if (!source.ok) return json({ error: t(source.error) }, { status: 422, headers });
  const { licence, credit } = media;
  return json(
    {
      id,
      filename: media.filename,
      url: `/admin/${tenant.slug}/media/${id}/variant/${source.file}`,
      confirm: source.confirm,
      maker: credit.photographer ?? credit.work?.maker ?? '',
      source: media.source ?? '',
      licence: licence ? (licence.text ?? t(`block.licence.${licence.code}`)) : '',
    },
    { headers }
  );
};
