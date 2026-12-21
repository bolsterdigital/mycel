// The newsletter uses the same native editor actions and revision conflict handling. Redirects
// back to that editor retain their query and fragment on the workbench's address.
import { isRedirect, redirect } from '@sveltejs/kit';
import type { RequestEvent } from '@sveltejs/kit';
import { editionEditorTarget, editionOverviewPath } from '#lib/editor/edition/path.js';
import { readEdition } from './edition-overview.js';
import { requireTenantPrincipal } from '../admin/admin.js';
import { loaded, text } from '../admin/admin-actions.js';
import { runtime } from '../runtime.js';
import { useCases, type Principal } from '@mycel/core';
import { emailFramePath } from './email-preview.js';

export function editionActions<
  E extends RequestEvent<{ tenant: string; itemId: string }>,
  T extends Record<string, (event: E) => unknown>,
>(actions: T): T {
  return Object.fromEntries(
    Object.entries(actions).map(([name, action]) => [
      name,
      async (event: E) => {
        const target = editionEditorTarget(event.url.pathname);
        if (!target) return action(event);
        const { principal } = await requireTenantPrincipal(
          event.locals,
          event.url,
          event.params.tenant
        );
        await readEdition(principal, event.params.itemId);
        try {
          return await action(event);
        } catch (error) {
          if (
            isRedirect(error) &&
            (error.location === target ||
              error.location.startsWith(`${target}?`) ||
              error.location.startsWith(`${target}#`))
          ) {
            redirect(error.status, event.url.pathname + error.location.slice(target.length));
          }
          throw error;
        }
      },
    ])
  ) as T;
}

export async function workspaceMail(
  principal: Principal,
  tenant: string,
  itemId: string,
  work: string
) {
  const { editions } = await loaded(
    runtime().invoker.run(useCases.listEditions, principal, { itemId })
  );
  const last = editions[0];
  const locale =
    last?.locales.find((l) => l.locale === work)?.locale ?? last?.locales[0]?.locale ?? work;
  return { frame: emailFramePath(tenant, itemId, locale, last?.id ?? null), sent: !!last };
}

export function finishEdition(tenant: string, id: string, data: FormData) {
  if (text(data, 'finishEdition') === 'yes') {
    redirect(
      303,
      `${editionOverviewPath(tenant, id)}?locale=${encodeURIComponent(text(data, 'editLocale'))}`
    );
  }
}
