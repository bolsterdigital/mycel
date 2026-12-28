// The form-action plumbing every admin page shares: run one use case as the operator and turn a
// UseCaseError into a form failure with catalog copy. A refusal by an entitlement or a
// suspension names what was refused, never a price (ADR 015 rule 3). Rejected: a copy per page,
// which lets the error mapping of the admin pages drift apart.
//
// `loaded` is the same mapping for a page load: a refusal there becomes the admin's
// error page with its status, so a member without the capability sees "no access" instead of a
// server error that `handleError` reports as a failure. The use case decides; the route asks
// nothing itself. Rejected: `handleError` (SvelteKit fixes the status of an unknown error at 500
// before it runs) and wrapping each whole load (the generated `$types` proxy only types a load
// that is a function literal).
import { error, fail, type ActionFailure } from '@sveltejs/kit';
import { BLOCK_TYPES, UseCaseError, type Principal, type UseCaseErrorCode } from '@mycel/core';
import { requireTenantPrincipal } from './admin.js';
import { refusalOf } from '../http/refuse.js';
import type { UiKey } from '../../../i18n/index.js';

export type Failure = ActionFailure<{
  action: string;
  error: UiKey;
  what?: UiKey;
  email?: string;
  hostname?: string;
  id?: string;
  filename?: string;
  n?: number;
}>;

export interface ActionEvent {
  locals: App.Locals;
  url: URL;
  params: { tenant: string };
  request: Request;
}

/**
 * Catalog copy per outcome; `issues` maps the i18n key core put in the first issue, and wins over
 * `conflict` and `invalid` when it has a line for that key.
 */
export interface ActionCopy {
  conflict: UiKey;
  invalid?: UiKey;
  notFound?: UiKey;
  issues?: Record<string, UiKey>;
}

const statusOf: Record<UseCaseErrorCode, number> = {
  invalid_input: 400,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  limit_exceeded: 403,
  suspended: 403,
};

/** What a `limit_exceeded` refused, from the i18n key core put in its issue. */
const LIMIT_WHAT: Record<string, UiKey> = {
  'entitlements.limit.supporters.max': 'admin.limit.what.supporters',
  'entitlements.limit.operators.max': 'admin.limit.what.operators',
  'entitlements.limit.custom_domains.max': 'admin.limit.what.customDomains',
  'entitlements.limit.media.storage_max_bytes': 'admin.limit.what.storage',
};
const FEATURE_WHAT: Record<string, UiKey> = {
  createKey: 'admin.limit.what.apiKeys',
  addHostname: 'admin.limit.what.customDomains',
  updateVisibility: 'admin.limit.what.publicSite',
};

/**
 * A switched-off feature in a sentence that reads for each: a block type core named, or what this
 * action is about. Without either the sentence has no `{what}` at all, because Dutch "geen" cannot
 * take a "dit onderdeel" (#140). Rejected: one `{what}` for all, which is how it read "Deze site
 * heeft geen dit onderdeel".
 */
function featureOff(e: UseCaseError, action: string): { error: UiKey; what?: UiKey } {
  const block = BLOCK_TYPES.find((type) => type === e.issues[0]?.params?.['blockType']);
  if (block) return { error: 'admin.limit.featureOff.block', what: `admin.block.type.${block}` };
  const what = FEATURE_WHAT[action];
  return what
    ? { error: 'admin.limit.featureOff', what }
    : { error: 'admin.limit.featureOff.other' };
}

function limitFailure(e: UseCaseError, action: string): { error: UiKey; what?: UiKey } {
  const key = e.issues[0]?.message ?? '';
  if (key === 'forms.mail.test.rate-limited') return { error: 'admin.forms.testMailLimited' };
  return key === 'entitlements.feature-off'
    ? featureOff(e, action)
    : { error: 'admin.limit.reached', what: LIMIT_WHAT[key] ?? 'admin.limit.what.other' };
}

export const text = (data: FormData, name: string) => {
  const v = data.get(name);
  return typeof v === 'string' ? v : '';
};

export const fields = (data: FormData): Record<string, string> =>
  Object.fromEntries(
    [...data.entries()].filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  );
/**
 * Run one action as the operator; a UseCaseError becomes a form failure with catalog copy.
 * `details` adds values to a failure (the usage count of media that is in use).
 */
export async function act<T>(
  event: ActionEvent,
  action: string,
  copy: ActionCopy,
  fn: (principal: Principal, data: FormData) => Promise<T>,
  details?: (
    e: UseCaseError,
    principal: Principal,
    data: FormData
  ) => Promise<Record<string, string | number>>
): Promise<T | Failure> {
  const { principal } = await requireTenantPrincipal(event.locals, event.url, event.params.tenant);
  const data = await event.request.formData();
  try {
    return await fn(principal, data);
  } catch (e) {
    const refusal = refusalOf(e);
    const extra = {
      email: text(data, 'email'),
      hostname: text(data, 'hostname'),
      id: text(data, 'id'),
      ...(details ? await details(refusal, principal, data) : {}),
    };
    const { status, body } = failureOf(refusal, action, copy);
    return fail(status, { ...body, ...extra });
  }
}

/**
 * The status and catalog copy of a UseCaseError, for an action that builds its own failure (the
 * content admin re-renders a whole form from the posted values). An `issues` line wins for a
 * `conflict` too, because one use case can refuse for more than one reason: deleting an item is
 * refused while others link to it and while it is a campaign's landing page. Rejected: a
 * try/catch per route, which every next conflict with its own sentence would have to repeat.
 */
export function failureOf(
  e: UseCaseError,
  action: string,
  copy: ActionCopy
): { status: number; body: { action: string; error: UiKey; what?: UiKey } } {
  const status = statusOf[e.code];
  if (e.code === 'limit_exceeded') return { status, body: { action, ...limitFailure(e, action) } };
  if (e.code === 'suspended') return { status, body: { action, error: 'admin.error.suspended' } };
  const issue = copy.issues?.[e.issues[0]?.message ?? ''];
  const error: UiKey =
    e.code === 'conflict'
      ? (issue ?? copy.conflict)
      : e.code === 'not_found'
        ? (copy.notFound ?? 'admin.error.notFound')
        : e.code === 'forbidden'
          ? e.issues[0]?.message === 'mailing.edition.scheduled-write'
            ? 'admin.newsletter.schedule.write'
            : 'admin.error.forbidden'
          : (issue ?? copy.invalid ?? 'admin.error.invalid');
  return { status, body: { action, error } };
}

/** What a refusal in a page load becomes; any other UseCaseError stays a failure. */
const LOAD_STATUS: Partial<Record<UseCaseErrorCode, 400 | 403 | 404>> = {
  invalid_input: 400,
  forbidden: 403,
  not_found: 404,
};

/**
 * Await one use case in a page load: `forbidden`, `not_found` and `invalid_input` become the
 * admin's error page with that status (its copy comes from the catalog by status, the message is
 * the code); everything else is rethrown as it was.
 */
export async function loaded<T>(result: Promise<T>): Promise<T> {
  try {
    return await result;
  } catch (e) {
    const status = e instanceof UseCaseError ? LOAD_STATUS[e.code] : undefined;
    if (status === undefined) throw e;
    error(status, (e as UseCaseError).code);
  }
}

/** A lookup's result, or `null` when it is not there; any other error stays an error. */
export async function orNull<T>(run: Promise<T>): Promise<T | null> {
  try {
    return await run;
  } catch (e) {
    if (refusalOf(e).code === 'not_found') return null;
    throw e;
  }
}
