// Sort across the complete section directory without changing the existing registry cursor.
import { can, MAX_PAGE_SIZE, useCases, type Section } from '@mycel/core';
import { loaded } from '#lib/server/admin/admin-actions.js';
import { runtime } from '#lib/server/runtime.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent, locals }) => {
  await parent();
  const principal = locals.principal!;
  const sections: Section[] = [];
  let after: string | null = null;
  do {
    const page: { sections: Section[]; next: string | null } = await loaded(
      runtime().invoker.run(useCases.listSections, principal, {
        ...(after ? { after } : {}),
        limit: MAX_PAGE_SIZE,
      })
    );
    sections.push(...page.sections);
    after = page.next;
  } while (after);
  sections.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));

  return { sections, write: can(principal, 'content:write') };
};
