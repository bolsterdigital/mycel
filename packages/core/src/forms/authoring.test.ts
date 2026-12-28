// Authoring regressions cover capability separation, stale saves and immutable accepted history.
import { FormField } from './fields.js';
import { pick } from '../i18n/locale.js';
import { beforeEach, describe, it, expect } from 'vitest';
import { FormDefinition, formDefinitionName } from './model.js';
import { Invoker } from '../invoke.js';
import { buildRegistry, useCases } from '../use-cases.js';
import { systemPrincipal, anonymousPrincipal, type Principal } from '../principal.js';
import {
  MemoryUnitOfWork,
  TENANT,
  conditionalProbeForm,
  probeFormMail,
  principal,
} from '../testing/index.js';
const id = '01900000-0000-7000-8000-00000000f000';
const admin = systemPrincipal(TENANT, 'authoring-test');
describe('form authoring', () => {
  let uow: MemoryUnitOfWork, invoker: Invoker;
  beforeEach(async () => {
    uow = new MemoryUnitOfWork();
    invoker = new Invoker(buildRegistry(), uow);
    await uow.run(admin, (ctx) => ctx.forms.insert(conditionalProbeForm(id)));
  });
  it('requires authoring and publishing, not anonymous submission permission', async () => {
    const publicWriter = anonymousPrincipal(TENANT, ['forms:read', 'forms:write']);
    await expect(
      invoker.run(useCases.createForm, publicWriter, { kind: 'contact' })
    ).rejects.toMatchObject({ code: 'forbidden' });
    const author: Principal = { ...admin, capabilities: ['content:write'] };
    for (const kind of ['contact', 'rsvp', 'other'] as const)
      expect((await invoker.run(useCases.createForm, author, { kind })).kind).toBe(kind);
    for (const kind of ['signup', 'petition'] as const)
      await expect(invoker.run(useCases.createForm, author, { kind })).rejects.toMatchObject({
        code: 'forbidden',
      });
    const { form, version } = await invoker.run(useCases.getFormForAuthoring, author, { id });
    await expect(
      invoker.run(useCases.updateForm, author, { baseVersion: version, value: form })
    ).rejects.toMatchObject({ code: 'forbidden' });
    const created = await invoker.run(useCases.createForm, admin, { kind: 'signup' });
    expect(created.fields.map((f) => f.id)).toEqual(['email', 'consent']);
    // The button says what the visitor does, per kind and in both languages.
    const create = (kind: 'contact' | 'petition' | 'rsvp' | 'other') =>
      invoker.run(useCases.createForm, admin, { kind });
    const label = async (kind: Parameters<typeof create>[0]) => (await create(kind)).submitLabel;
    expect(created.submitLabel).toEqual({ en: 'Sign up', nl: 'Aanmelden' });
    expect(await label('petition')).toEqual({ en: 'Sign the petition', nl: 'Teken de petitie' });
    expect(await label('rsvp')).toEqual({ en: 'Register', nl: 'Aanmelden' });
    expect(await label('contact')).toEqual({ en: 'Send', nl: 'Versturen' });
    // A form no other kind describes starts as a contact form, apart from its own name.
    const [contact, other] = [await create('contact'), await create('other')];
    expect(other).toEqual({ ...contact, id: other.id, kind: 'other' });
    expect(other.fields.map((f) => f.id)).toEqual(['email']);
  });
  it.each([
    { 'mailing.enabled': false },
    { blocks: { 'signup-form': false } },
    { blocks: { overview: false } },
  ])('skips implicit archives and refuses explicit archives with %j', async (entitlements) => {
    const editor = principal({
      actor: { kind: 'operator', operatorId: 'editor' },
      capabilities: ['content:write', 'content:publish'],
      entitlements,
    });
    const archive = (list: string) => invoker.run(useCases.getArchive, editor, { list });
    await expect(
      invoker.run(useCases.createForm, editor, {
        kind: 'signup',
        list: 'other-news',
        archiveAddresses: {},
      })
    ).rejects.toMatchObject({ code: 'limit_exceeded' });
    expect(await archive('other-news')).toEqual({ addresses: {}, pageId: null });
    const created = await invoker.run(useCases.createForm, editor, { kind: 'signup' });
    expect(await archive(created.list)).toEqual({ addresses: {}, pageId: null });
    const { form, version } = await invoker.run(useCases.getFormForAuthoring, editor, {
      id: created.id,
    });
    const updated = await invoker.run(useCases.updateForm, editor, {
      baseVersion: version,
      value: { ...form, list: 'other-news' },
    });
    expect(updated.list).toBe('other-news');
    expect(await archive(updated.list)).toEqual({ addresses: {}, pageId: null });
    expect((await invoker.run(useCases.getFormForAuthoring, editor, { id: form.id })).form).toEqual(
      updated
    );
  });
  it('creates an archive for an entitled editor on list creation and scope change', async () => {
    const editor = principal({ capabilities: ['content:write', 'content:publish'] });
    const created = await invoker.run(useCases.createForm, editor, {
      kind: 'signup',
      list: 'first-news',
      archiveAddresses: { nl: 'eerste-nieuwsbrief', en: 'first-newsletter' },
    });
    expect(await invoker.run(useCases.getArchive, editor, { list: created.list })).toEqual({
      addresses: { nl: 'eerste-nieuwsbrief', en: 'first-newsletter' },
      pageId: expect.any(String),
    });
    const { form, version } = await invoker.run(useCases.getFormForAuthoring, editor, {
      id: created.id,
    });
    const updated = await invoker.run(useCases.updateForm, editor, {
      baseVersion: version,
      value: { ...form, list: 'second-news' },
    });
    expect(await invoker.run(useCases.getArchive, editor, { list: updated.list })).toEqual({
      addresses: { nl: 'nieuwsbrief', en: 'newsletter' },
      pageId: expect.any(String),
    });
  });
  it('retains ids, conflicts on stale saves and leaves accepted snapshots unchanged', async () => {
    const accepted = await invoker.run(useCases.submitForm, admin, {
      formId: id,
      locale: 'en',
      values: { email: 'a@example.org', contact_only: true, topic: 'question', message: 'Hello' },
    });
    expect(accepted.status).toBe('accepted');
    const original = await invoker.run(useCases.getForm, admin, { id });
    expect(original.form.name).toBeUndefined();
    expect(formDefinitionName(original.form, 'nl')).toBe(original.form.list);
    const value = structuredClone(original.form);
    value.name = { nl: 'Nieuwsbrief', en: 'Newsletter', de: 'Nachrichten' };
    await invoker.run(useCases.updateForm, admin, { baseVersion: original.version, value });
    const latest = await invoker.run(useCases.getFormForAuthoring, admin, { id });
    expect(latest.version).not.toBe(original.version);
    expect(latest.form.name).toEqual(value.name);
    expect(latest.form.fields).toEqual(original.form.fields);
    expect((await invoker.run(useCases.listForms, admin, {})).forms[0]?.name).toEqual(value.name);
    expect(formDefinitionName(latest.form, 'fr', 'nl')).toBe('Nieuwsbrief');
    expect(formDefinitionName(latest.form, 'en')).toBe('Newsletter');
    expect(FormDefinition.safeParse({ ...value, name: {} }).success).toBe(false);
    expect(FormDefinition.safeParse({ ...value, name: { en: ' ' } }).success).toBe(false);
    await expect(
      invoker.run(useCases.updateForm, admin, {
        baseVersion: original.version,
        value: original.form,
      })
    ).rejects.toMatchObject({ code: 'conflict' });
    if (accepted.status !== 'accepted') throw new Error('fixture');
    const stored = await uow.run(admin, (c) => c.submissions.findById(accepted.submissionId));
    expect(stored?.evaluation?.definition.name).toBeUndefined();
    expect(stored?.evaluation?.version).toBe(original.version);
    expect(stored?.evaluation?.definition.fields[0]?.label.en).toBe(
      original.form.fields[0]?.label.en
    );
    const listed = await invoker.run(useCases.listFormSubmissions, admin, { formId: id });
    expect(listed.submissions[0]?.email).toBe('a@example.org');
    expect(listed.submissions[0]?.version).toBe(original.version);
  });
  it('refuses edits that break configured mail references and isolates tenants', async () => {
    await invoker.run(useCases.updateFormMailSettings, admin, {
      baseVersion: 0,
      value: probeFormMail(id),
    });
    const original = await invoker.run(useCases.getForm, admin, { id });
    const value = {
      ...original.form,
      fields: original.form.fields.filter((f) => f.name !== 'message'),
    };
    await expect(
      invoker.run(useCases.updateForm, admin, { baseVersion: original.version, value })
    ).rejects.toMatchObject({ code: 'invalid_input' });
    const other = systemPrincipal('01900000-0000-7000-8000-00000000bbbb', 'test');
    expect(await invoker.run(useCases.listForms, other, {})).toEqual({ forms: [] });
    await expect(
      invoker.run(useCases.listFormSubmissions, other, { formId: id })
    ).rejects.toMatchObject({ code: 'not_found' });
  });
});

it('only inherits help when the translation is absent', () => {
  const field = { type: 'text', required: false, name: 'name', label: { nl: 'Naam' } };
  for (const [help, expected] of [
    [undefined, undefined],
    [{ nl: 'Naam' }, 'Naam'],
    [{ nl: 'Naam', en: '' }, ''],
    [{ nl: 'Naam', en: 'Name' }, 'Name'],
  ] as const) {
    const parsed = FormField.parse({ ...field, help });
    expect(parsed.help && pick(parsed.help, 'en', 'nl')).toBe(expected);
  }
});
