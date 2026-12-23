// Make an image in the house style of this site and store it in Media
// (docs/reference/media.md § Making an image). This page reads the style and the first photos of
// the picker; the image itself is made in the browser and goes through the ordinary upload route,
// so a revoked membership or a lost right stops it there.
//
// `?fonts=theme` is the editor's go-ahead for the catalogue font instead of the site's own
// (house-style.ts). An address and not a client state, so it works before hydration and a reload
// keeps it.
import { runtime } from '#lib/server/runtime.js';
import { houseStyle, houseStyleSources } from '#lib/server/admin/media/house-style.js';
import { imageCreatorFor, mayMakeImages } from '#lib/server/admin/media/image-creator.js';
import { mediaChoices } from '#lib/server/content/content-blocks.js';
import { refuse } from '#lib/server/http/refuse.js';
import { langOf, ui } from '../../../../../../i18n/index.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals, url }) => {
  const { tenant } = await parent();
  const principal = locals.principal!;
  if (!mayMakeImages(principal)) refuse(403);
  const rt = runtime();
  const t = ui(langOf(locals));
  const [style, choices] = await Promise.all([
    houseStyle(
      tenant.slug,
      { light: t('admin.imageEditor.light'), dark: t('admin.imageEditor.dark') },
      houseStyleSources(rt, principal)
    ),
    mediaChoices(principal, []),
  ]);
  return {
    tenant,
    locale: langOf(locals),
    style,
    choices,
    replacedFonts: url.searchParams.get('fonts') === 'theme',
    window: !!imageCreatorFor(rt.config, principal),
  };
};
