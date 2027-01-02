// One form as it was last saved, in one locale and in the site's own theme: the document that the
// form builder frames beside its list of fields. A document of its own, because the admin sets the
// same custom properties on `:root` as a site's theme does and styles bare form elements besides.
// Whoever may edit forms may see it (`content:write`); an unknown form or locale is a 404.
// With `field` or `newField` the form holds that one field, always shown whatever its condition says:
// the sample in the panel where the field is edited.
// Rejected: the form inside the builder's page with the site's values around it, which needs a
// second form of every theme stylesheet and an exception to each rule for the admin's own fields.
import { isUuid, useCases, type FormDefinition, type FormField } from '@mycel/core';
import { fieldKey } from '#lib/admin/forms/field-list.js';
import { fieldTypes } from '#lib/admin/forms/field-types.js';
import { blockCopy } from '#lib/blocks/copy.js';
import { toRenderForm } from '#lib/blocks/render-form.js';
import { loaded } from '#lib/server/admin/admin-actions.js';
import { requireTenantPrincipal } from '#lib/server/admin/admin.js';
import {
  PREVIEW_HEADERS,
  previewBase,
  previewSite,
  previewTheme,
  siteReader,
} from '#lib/server/content/preview.js';
import { refuse } from '#lib/server/http/refuse.js';
import { siteTheme } from '#lib/server/public/theme.js';
import { runtime } from '#lib/server/runtime.js';
import { langOf, ui } from '../../../../../../../i18n/index.js';
import type { PageServerLoad } from './$types';

export const csr = false;

/** One field on its own, as it is stored or as a new one of its type starts. */
function oneField(form: FormDefinition, query: URLSearchParams, locale: string) {
  const type = fieldTypes.find((name) => name === query.get('newField'));
  const words = type && { [locale]: ui(locale)(`admin.forms.option.${type}`) };
  const field = type
    ? ({
        name: 'new',
        type,
        label: words,
        required: false,
        ...(type === 'choice' || type === 'multiple-choice'
          ? { options: [{ value: 'new', label: words }] }
          : {}),
      } as FormField)
    : form.fields.find((item) => fieldKey(item) === query.get('field'));
  if (!field) refuse(404);
  return {
    ...form,
    kind: 'other' as const,
    fields: [{ ...field, activeWhen: undefined, requiredWhen: undefined } as FormField],
  };
}

export const load: PageServerLoad = async ({ locals, url, params, setHeaders }) => {
  setHeaders(PREVIEW_HEADERS);
  const { tenant, principal } = await requireTenantPrincipal(locals, url, params.tenant);
  const locale = url.searchParams.get('locale') ?? tenant.defaultLocale;
  if (!isUuid(params.id) || !tenant.locales.includes(locale)) refuse(404);
  const { invoker } = runtime();
  const id = { id: params.id };
  const stored = await loaded(invoker.run(useCases.getFormForAuthoring, principal, id));
  const alone = url.searchParams.has('field') || url.searchParams.has('newField');
  const form = alone ? oneField(stored.form, url.searchParams, locale) : stored.form;
  const site = await previewSite(tenant);
  // What a membership costs is read as a visitor reads it, but always with the form: whoever sets
  // its fields sees them, also while the site cannot take a payment yet.
  const sold =
    form.kind === 'membership'
      ? (await loaded(invoker.run(useCases.getForm, siteReader(site), id))).membership
      : undefined;
  const admin = langOf(locals);
  locals.lang = locale;
  return {
    admin,
    alone,
    form: toRenderForm(
      { form, membership: sold && { ...sold, payable: true } },
      locale,
      tenant.defaultLocale
    )!,
    model: { locale, copy: blockCopy(locale) },
    theme: previewTheme(await siteTheme(site), previewBase(tenant.slug)),
  };
};
