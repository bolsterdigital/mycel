// One form's public definition and private actions are loaded through separate capabilities.
// Every native post goes through registry authorization, fingerprint or settings version checks.
import { randomUUID } from 'node:crypto';
import { fail } from '@sveltejs/kit';
import {
  anonymousPrincipal,
  can,
  useCases,
  UseCaseError,
  notFound,
  type Principal,
} from '@mycel/core';
import { act, loaded, text } from '#lib/server/admin/admin-actions.js';
import { runtime } from '#lib/server/runtime.js';
import { checked, fieldInput, predicate, updateDefinition } from '#lib/server/forms/input.js';
import { changeFormMail } from '#lib/server/forms/mail-input.js';
import { editOptionRows } from '#lib/server/forms/options.js';
import type { Actions, PageServerLoad } from './$types';
const copy = {
  conflict: 'admin.forms.conflict',
  invalid: 'admin.forms.invalid',
  notFound: 'admin.forms.missing',
} as const;
const run = () => runtime().invoker;
export const load: PageServerLoad = async ({ parent, locals, params }) => {
  await parent();
  const p = locals.principal!;
  // The authoring inventory is the capability gate, independent of public form.get.
  await loaded(run().run(useCases.listForms, p, {}));
  const definition = await loaded(run().run(useCases.getFormForAuthoring, p, { id: params.id }));
  const mail = can(p, 'mailing:read')
    ? await loaded(run().run(useCases.getFormMailSettings, p, {}))
    : null;
  const feeds = can(p, 'connections:read')
    ? await loaded(run().run(useCases.getFormFeeds, p, {}))
    : null;
  const connections = can(p, 'connections:read')
    ? (await loaded(run().run(useCases.listConnections, p, {}))).connections
    : [];
  const submissionCount = can(p, 'supporters:read')
    ? (await loaded(run().run(useCases.listFormSubmissions, p, { formId: params.id, limit: 1 })))
        .total
    : null;
  const membership =
    definition.form.kind === 'membership'
      ? (
          await loaded(
            run().run(
              useCases.getForm,
              anonymousPrincipal(
                { id: p.tenantId, status: p.tenantStatus, entitlements: p.entitlements },
                ['forms:read']
              ),
              { id: params.id }
            )
          )
        ).membership
      : undefined;
  const testRequestId = mail && can(p, 'mailing:send') ? randomUUID() : null;
  return { definition, mail, feeds, connections, submissionCount, membership, testRequestId };
};
const done = () => ({ done: true });
const defaultLocale = async (slug: string) => {
  const tenant = await runtime().tenants.findBySlug(slug);
  if (!tenant) throw notFound('tenant');
  return tenant.defaultLocale;
};
const sample = async (principal: Principal, id: string, data: FormData) => {
  const { form } = await run().run(useCases.getFormForAuthoring, principal, { id });
  const values = Object.fromEntries(
    form.fields.map((f) => [
      f.name,
      ['consent', 'checkbox'].includes(f.type)
        ? checked(data, `sample.${f.name}`)
        : f.type === 'multiple-choice'
          ? data
              .getAll(`sample.${f.name}`)
              .filter((value): value is string => typeof value === 'string')
          : text(data, `sample.${f.name}`),
    ])
  );
  return { form, values };
};
export const actions: Actions = {
  definition: (event) =>
    act(event, 'definition', copy, async (p, data) => {
      const { form } = await run().run(useCases.getFormForAuthoring, p, { id: event.params.id });
      await run().run(useCases.updateForm, p, {
        baseVersion: text(data, 'version'),
        value: updateDefinition(data, form, await defaultLocale(event.params.tenant)),
      });
      return done();
    }),
  options: (event) =>
    act(event, 'options', copy, async (p, data) => {
      if (!can(p, 'content:publish')) throw new UseCaseError('forbidden', 'form editing');
      const { form, version } = await run().run(useCases.getFormForAuthoring, p, {
        id: event.params.id,
      });
      if (text(data, 'version') !== version) throw new UseCaseError('conflict', 'form changed');
      const id = text(data, 'fieldId');
      const old = form.fields.find((field) => (field.id ?? field.name) === id);
      if (id && !old) throw notFound('field');
      const type = old?.type ?? text(data, 'type');
      if (type !== 'choice' && type !== 'multiple-choice') {
        throw new UseCaseError('invalid_input', 'only choice fields have options');
      }
      const fallback = await defaultLocale(event.params.tenant);
      return {
        choiceDraft: {
          field: fieldInput(data, old, fallback, form.fields),
          rows: editOptionRows(data, old),
          version,
        },
      };
    }),
  mail: (event) =>
    act(event, 'mail', copy, async (p, data) => {
      const state = await run().run(useCases.getFormMailSettings, p, {});
      await run().run(useCases.updateFormMailSettings, p, {
        baseVersion: Number(text(data, 'version')),
        value: changeFormMail(state.value, event.params.id, data),
      });
      return done();
    }),
  feed: (event) =>
    act(event, 'feed', copy, async (p, data) => {
      const state = await run().run(useCases.getFormFeeds, p, {}),
        id = text(data, 'id');
      const cId = text(data, 'connectionId');
      const feed = {
        id,
        formId: event.params.id,
        enabled: checked(data, 'enabled'),
        connectionId: cId || null,
        connectionVersion: cId ? Number(text(data, 'connectionVersion')) : null,
        scope: text(data, 'scope'),
        confirmationOwner:
          text(data, 'confirmationOwner') === 'external'
            ? ('external' as const)
            : ('mycel' as const),
        operation:
          text(data, 'operation') === 'resubscribe'
            ? ('resubscribe' as const)
            : text(data, 'operation') === 'profile'
              ? ('profile' as const)
              : ('subscribe' as const),
        when: predicate(data, 'when'),
        mapping: text(data, 'mapping')
          .split('\n')
          .filter(Boolean)
          .map((line) => {
            const [fieldId, target] = line.split('=');
            return { fieldId: fieldId?.trim() ?? '', target: target?.trim() ?? '' };
          }),
      };
      await run().run(useCases.updateFormFeeds, p, {
        baseVersion: Number(text(data, 'version')),
        value: {
          feeds: [
            ...state.state.value.feeds.filter((f) => f.id !== id),
            ...(text(data, 'command') === 'removeFeed' ? [] : [feed]),
          ],
        },
      });
      return done();
    }),
  sendTest: (event) =>
    act(
      event,
      'sendTest',
      {
        ...copy,
        notFound: 'admin.forms.testMailMissing',
      },
      async (p, data) => {
        const { values } = await sample(p, event.params.id, data);
        const locale = text(data, 'locale');
        try {
          const testMail = await run().run(useCases.sendFormMailTest, p, {
            formId: event.params.id,
            actionId: text(data, 'mailAction'),
            requestId: text(data, 'requestId'),
            locale,
            values,
          });
          return { testMail, sample: { locale, values } };
        } catch (error) {
          if (
            error instanceof UseCaseError &&
            error.code === 'limit_exceeded' &&
            error.issues[0]?.message === 'forms.mail.test.rate-limited'
          )
            return fail(429, { action: 'sendTest', error: 'admin.forms.testMailLimited' as const });
          throw error;
        }
      }
    ),
  preview: (event) =>
    act(event, 'preview', copy, async (p, data) => {
      const { form, values } = await sample(p, event.params.id, data);
      const mail = can(p, 'mailing:read')
        ? await run().run(useCases.previewFormMail, p, {
            formId: form.id,
            locale: text(data, 'locale'),
            values,
          })
        : null;
      const feeds = can(p, 'connections:configure')
        ? await run().run(useCases.getFormFeeds, p, {})
        : null;
      const results = await Promise.all(
        (feeds?.state.value.feeds.filter((f) => f.formId === form.id) ?? []).map(async (f) => ({
          id: f.id,
          ...(await run().run(useCases.testFormFeed, p, { feedId: f.id, values })),
        }))
      );
      const actionId = text(data, 'mailAction');
      return {
        preview: { mail, feeds: results, actionId },
        sample: { values, locale: text(data, 'locale') },
      };
    }),
};
