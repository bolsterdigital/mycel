// One native public form post (ADR 009: works without JavaScript; validation happens in the core
// use case), shared by every route that renders a form: a content page and a section's form to
// follow it by mail (MY-318). The route keeps what is its own: where a thank-you goes, and a gift's
// return page. Rejected: a copy of this per route, where the honeypot, the timing token and the
// failure classes would drift apart.

import { fail, type ActionFailure } from '@sveltejs/kit';
import {
  anonymousPrincipal,
  arrivalText,
  parseArrivalText,
  translate,
  useCases,
  type SubmitResult,
} from '@mycel/core';
import { currentContext } from '@mycel/observability';
import { runtime } from '../../runtime.js';
import { absoluteSiteUrl, siteTenant, type Site } from '../../site.js';
import { failureFor } from './form-post.js';

type Values = Record<string, string | string[]>;

/** What the page shows again after a refused post: the form, its errors and what was typed. */
export interface FormFailureBody {
  formId: string;
  errors: { field: string; message: string }[];
  message: string | null;
  values: Values;
  /** How the visitor first reached the page, so sending the form again keeps it. */
  arrival?: string;
}

export interface Submitted {
  formId: string;
  result: SubmitResult;
}

const text = (data: FormData, name: string): string => {
  const v = data.get(name);
  return typeof v === 'string' ? v : '';
};

/**
 * Field values by name; the core reads them against the definition. Unchecked checkboxes are
 * absent from the post, which the core reads as "not given".
 */
function postedValues(data: FormData): Values {
  const values: Values = {};
  for (const [name, value] of data)
    if (
      typeof value === 'string' &&
      !name.startsWith('_') &&
      name !== 'formId' &&
      name !== 'locale' &&
      name !== 'website'
    )
      values[name] =
        data.getAll(name).length > 1
          ? data.getAll(name).filter((v): v is string => typeof v === 'string')
          : value;
  return values;
}

/** The posted arrival as the text of the hidden field, or nothing: only what core knows returns. */
function postedArrival(data: FormData): { arrival?: string } {
  const arrival = parseArrivalText(text(data, '_arrival'));
  return arrival ? { arrival: arrivalText(arrival) } : {};
}

/**
 * Submit the posted form as a visitor of `site`, from the page at site path `here`. A post the
 * core could not take at all comes back as `failure`, to return as it is; anything else as the result,
 * for the route to thank, redirect or refuse with `refusedPost`.
 */
export async function submitPublicForm(input: {
  site: Site;
  locale: string;
  data: FormData;
  here: string;
  clientAddress: string;
  /** Only a donation form reads it: where the provider sends the visitor back. */
  returnUrl?: string;
}): Promise<Submitted | { failure: ActionFailure<FormFailureBody> }> {
  const { site, locale, data, here } = input;
  const rt = runtime();
  const formId = text(data, 'formId');
  const values = postedValues(data);
  // Tenant from the site being visited, identity from the connection: nothing in the posted
  // body can choose a tenant or raise capabilities (ADR 002 rule 3). The locale is the path's.
  const visitor = anonymousPrincipal(
    siteTenant(site),
    ['forms:write'],
    rt.signer.hashIp(input.clientAddress)
  );
  try {
    const result = await rt.invoker.run(useCases.submitForm, visitor, {
      formId,
      formVersion: text(data, '_formVersion') || undefined,
      values,
      locale,
      // Provenance in the site's canonical address (ADR 014 rule 6), not the request's.
      pageUrl: await absoluteSiteUrl(site, here),
      ...(input.returnUrl ? { returnUrl: input.returnUrl } : {}),
      arrival: parseArrivalText(text(data, '_arrival')) ?? undefined,
      // An absent honeypot field is not an empty one: the core refuses a post without it.
      spam: {
        honeypot: data.has('website') ? text(data, 'website') : undefined,
        startedToken: text(data, '_started'),
        // Empty without JavaScript: the core then takes the stricter `unproven` route.
        proof: text(data, '_proof') || undefined,
      },
    });
    return { formId, result };
  } catch (e) {
    const failure = failureFor(e, locale, currentContext().requestId ?? '-');
    if (failure.report === 'error') {
      rt.errors.capture(e, { tags: { operation: 'form.submit' } });
      rt.log.error('form.submit failed', { formId });
    } else if (failure.report === 'info') rt.log.info('form.submit malformed', { formId });
    return {
      failure: fail(failure.status, {
        formId,
        errors: [],
        message: failure.message,
        values,
        ...postedArrival(data),
      }),
    };
  }
}

/**
 * Whether the visitor is thanked. A tripped honeypot and a recipient in cooldown get the same
 * thank-you as a person, so a bot learns nothing, and nobody learns whether an address was just
 * used.
 */
export function thanked(result: SubmitResult): boolean {
  return (
    result.status === 'accepted' ||
    (result.status === 'rejected' &&
      (result.reason === 'spam' || result.reason === 'recipient-limited'))
  );
}

/** The failure for a post that is not thanked: its field errors, or why it was refused. */
export function refusedPost(
  { formId, result }: Submitted,
  data: FormData,
  locale: string
): ActionFailure<FormFailureBody> {
  const values = postedValues(data);
  if (result.status === 'invalid')
    return fail(400, {
      formId,
      errors: result.errors.map((e) => ({
        field: e.field,
        message: translate(locale, e.message),
      })),
      message: null,
      values,
      ...postedArrival(data),
    });
  return fail(
    result.status === 'rejected' && result.reason === 'unavailable'
      ? 503
      : result.status === 'rejected' && result.reason === 'rate-limited'
        ? 429
        : 400,
    {
      formId,
      errors: [],
      message: result.status === 'rejected' ? translate(locale, result.message) : null,
      values,
      ...postedArrival(data),
    }
  );
}
