// One form's public definition and private actions are loaded through separate capabilities.
// Every native post goes through registry authorization, fingerprint or settings version checks.
import { ui } from '../../../../../../i18n/index.js';
import { fail, redirect } from '@sveltejs/kit';
import {
  fieldKey,
  fieldListHref,
  fieldMove,
  fieldMoveId,
  fieldRowId,
} from '#lib/admin/forms/field-list.js';
import {
  settingsContext,
  settingsDestination,
  type SettingsDraft,
} from '#lib/admin/forms/settings-navigation.js';
import { fieldDraft, fieldDestination } from '#lib/server/forms/draft.js';
import { randomUUID } from 'node:crypto';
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
import { checked, localizedInput, predicate, updateDefinition } from '#lib/server/forms/input.js';
import { changeFormMail } from '#lib/server/forms/mail-input.js';
import { editOptionRows } from '#lib/server/forms/options.js';
import type { Actions, ServerLoadEvent } from '@sveltejs/kit';
type FormParams = { tenant: string; id: string };
const copy = {
  conflict: 'admin.forms.conflict',
  invalid: 'admin.forms.invalid',
  notFound: 'admin.forms.missing',
} as const;
const run = () => runtime().invoker;
export const load = async ({ parent, locals, params }: ServerLoadEvent<FormParams>) => {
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
const saveMail = async (p: Principal, id: string, data: FormData) => {
  const state = await run().run(useCases.getFormMailSettings, p, {});
  const baseVersion = Number(text(data, 'version'));
  if (baseVersion !== state.version)
    throw new UseCaseError('conflict', 'forms.mail.version.conflict');
  await run().run(useCases.updateFormMailSettings, p, {
    baseVersion,
    value: changeFormMail(state.value, id, data),
  });
};
const formTenant = async (slug: string) => {
  const tenant = await runtime().tenants.findBySlug(slug);
  if (!tenant) throw notFound('tenant');
  return tenant;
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
export const actions = {
  definition: async (event) => {
    const result = await act(event, 'definition', copy, async (p, data) => {
      const { form } = await run().run(useCases.getFormForAuthoring, p, { id: event.params.id });
      const { defaultLocale } = await formTenant(event.params.tenant);
      const value = updateDefinition(data, form, defaultLocale);
      await run().run(useCases.updateForm, p, { baseVersion: text(data, 'version'), value });
      const [direction, key] = text(data, 'step').split(':');
      if (
        !event.url.searchParams.has('reorder') ||
        !key ||
        (direction !== 'up' && direction !== 'down')
      )
        return done();
      const position = value.fields.findIndex((field) => fieldKey(field) === key);
      const reverse = direction === 'up' ? 'down' : 'up';
      const next = fieldMove(value.fields, position, direction);
      const back = fieldMove(value.fields, position, reverse);
      const focus =
        next && !next.blocked
          ? fieldMoveId(key, direction)
          : back && !back.blocked
            ? fieldMoveId(key, reverse)
            : fieldRowId(key);
      const preview = event.url.searchParams.get('previewLocale') ?? '';
      return { location: fieldListHref(event.url.pathname, preview, true, key) + '#' + focus };
    });
    if ('location' in result && result.location) redirect(303, result.location);
    return result;
  },
  field: async (event) => {
    let draft: ReturnType<typeof fieldDraft> | undefined;
    const result = await act(event, 'definition', copy, async (p, data) => {
      if (!can(p, 'content:publish')) throw new UseCaseError('forbidden', 'form editing');
      const current = fieldDraft(data);
      draft = current;
      const { form, version } = await run().run(useCases.getFormForAuthoring, p, {
        id: event.params.id,
      });
      const id = text(data, 'fieldId');
      const old = form.fields.find((f) => (f.id ?? f.name) === id);
      const decision = text(data, 'decision');
      const target = text(data, 'pending');
      if (current.destination || decision === 'stay') return { draft: current };
      const { defaultLocale, locales } = await formTenant(event.params.tenant);
      const lang = event.locals.lang;
      const labelLocale = lang && locales.includes(lang) ? lang : defaultLocale;
      const follow = decision === 'save' || decision === 'discard';
      const step = follow && /^(duplicate|remove|up|down):/.test(target);
      const save = decision !== 'discard';
      let returnId = old ? id : '';
      if (save || step) {
        if (text(data, 'version') !== version || (save && id && !old))
          throw new UseCaseError('conflict', 'form changed');
        if (data.has('previewHelp')) return { draft: current };
        if (data.has('applyHelp') || data.has('restoreHelp')) {
          const apply = data.has('applyHelp');
          const language = text(data, apply ? 'applyHelp' : 'restoreHelp');
          if (
            (old?.type ?? text(data, 'type')) !== 'url' ||
            !locales.includes(language) ||
            !/^(nl|en)(-|$)/.test(language)
          )
            throw new UseCaseError('invalid_input', 'help language');
          const values = current.values;
          for (const [key, backup, next] of [
            ['help.', 'previousHelp.', ui(language)('admin.forms.linkExample')],
            ['helpMode.', 'previousMode.', 'own'],
          ] as const) {
            if (apply) {
              values[backup + language] = values[key + language] ?? '';
              values[key + language] = next;
            } else {
              values[key + language] = values[backup + language] ?? '';
              delete values[backup + language];
            }
          }
          return { draft: current };
        }
        if (data.has('optionStep')) {
          const type = old?.type ?? text(data, 'type');
          if (type !== 'choice' && type !== 'multiple-choice')
            throw new UseCaseError('invalid_input', 'field type');
          current.rows = editOptionRows(data, old);
          return { draft: current };
        }
        let value = form;
        if (save) {
          data.set('command', 'field');
          value = updateDefinition(data, form, defaultLocale);
          if (!old && target === 'settings') returnId = fieldKey(value.fields.at(-1)!);
        }
        if (step) {
          const movement = new FormData();
          movement.set('step', target);
          value = updateDefinition(movement, value, defaultLocale);
        }
        await run().run(useCases.updateForm, p, { baseVersion: version, value });
      }
      const preview =
        follow && target === 'preview' ? text(data, 'previewLocale') : text(data, 'currentPreview');
      return {
        location: fieldDestination(
          follow ? target : 'close',
          event.url.pathname,
          returnId,
          preview,
          labelLocale,
          text(data, 'groups')
        ),
      };
    });
    if ('status' in result) {
      if (!draft) return result;
      return fail(result.status, { ...result.data, draft: { ...draft, failed: true } });
    }
    if (result.location) redirect(303, result.location);
    return result;
  },
  settings: async (event) => {
    let settingsDraft: SettingsDraft | undefined;
    const result = await act(event, 'settings', copy, async (p, data) => {
      const match = /\/settings\/(confirmations|notifications)\/?$/.exec(event.url.pathname);
      if (!match) throw notFound('form settings');
      const mail = match[1] === 'notifications';
      if (!can(p, mail ? 'mailing:send' : 'content:publish'))
        throw new UseCaseError('forbidden', 'form settings');
      const { form, version } = await run().run(useCases.getFormForAuthoring, p, {
        id: event.params.id,
      });
      const { locales } = await formTenant(event.params.tenant);
      const base = `/admin/${event.params.tenant}/forms/${form.id}`;
      const query = event.url.searchParams;
      const field = form.fields.find((item) => fieldKey(item) === query.get('field'));
      const context = settingsContext(query, field && fieldKey(field), locales);
      const leave = text(data, 'leave');
      const pending = leave || text(data, 'pending');
      const location = settingsDestination(base, context, pending);
      const decision = text(data, 'decision');
      const draft = {
        fields: Object.fromEntries(
          [...data].filter((pair): pair is [string, string] => typeof pair[1] === 'string')
        ),
        recipients: data.getAll('recipient').map(String),
        pending: decision === 'stay' || !location ? '' : pending,
      };
      settingsDraft = draft;
      if (decision === 'discard' && location) return { location };
      if (decision === 'stay') return { settingsDraft: draft };
      if (leave && location) {
        const unchanged =
          !mail &&
          text(data, 'version') === version &&
          locales.every(
            (locale) =>
              text(data, 'thankYou.' + locale).replaceAll('\r\n', '\n') ===
              (form.thankYou[locale] ?? '')
          );
        return unchanged ? { location } : { settingsDraft: draft };
      }
      if (mail) {
        if (data.has('remove')) data.set('command', text(data, 'remove'));
        await saveMail(p, event.params.id, data);
        return {
          location:
            (decision === 'save' && location) ||
            settingsDestination(base, context, 'notifications')!,
        };
      }
      const value = { ...form, thankYou: localizedInput(data, 'thankYou', form.thankYou) };
      await run().run(useCases.updateForm, p, { baseVersion: text(data, 'version'), value });
      return decision === 'save' && location ? { location } : done();
    });
    if ('status' in result && settingsDraft)
      return fail(result.status, { ...result.data, settingsDraft });
    if ('location' in result && result.location) redirect(303, result.location);
    return result;
  },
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
        const testMail = await run().run(useCases.sendFormMailTest, p, {
          formId: event.params.id,
          actionId: text(data, 'mailAction'),
          requestId: text(data, 'requestId'),
          locale,
          values,
        });
        return { testMail, sample: { locale, values } };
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
} satisfies Actions<FormParams>;
