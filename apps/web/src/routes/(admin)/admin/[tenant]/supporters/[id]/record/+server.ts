// Everything the site keeps about one supporter as a JSON download (`supporter.record.export`,
// ADR 003 rule 5), posted by the button on the supporter's page. A POST for the reasons of the
// list's export beside it (`../../export`): a command with an audit row, no JavaScript, no
// cross-site form. The use case decides who may and answers an erased supporter or an id of
// another site with not found; the file name carries the id and never the address. Indented,
// because a person opens it. Rejected: a link (a prefetch would run the export), and building the
// file here from the reads the page already does (it would need only `supporters:read`).
import { isUuid, useCases } from '@mycel/core';
import { requireTenantPrincipal } from '#lib/server/admin/admin.js';
import { loaded } from '#lib/server/admin/admin-actions.js';
import { PRIVATE_NO_STORE } from '#lib/server/http/http-cache.js';
import { refuse } from '#lib/server/http/refuse.js';
import { runtime } from '#lib/server/runtime.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, url, params }) => {
  const { principal } = await requireTenantPrincipal(locals, url, params.tenant);
  if (!isUuid(params.id)) refuse(404);
  const record = await loaded(
    runtime().invoker.run(useCases.exportSupporterRecord, principal, { supporterId: params.id })
  );
  const day = record.exportedAt.slice(0, 10);
  return new Response(`${JSON.stringify(record, null, 2)}\n`, {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'content-disposition': `attachment; filename="supporter-${params.tenant}-${params.id}-${day}.json"`,
      'cache-control': PRIVATE_NO_STORE,
      'x-content-type-options': 'nosniff',
    },
  });
};
