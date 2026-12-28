// Carrying out the register of removed sites (ADR 015 rule 7): what the worker's hourly
// `tenants.remove` and `mycel tenants delete` both run, on the schema owner's connection. Per
// registration: tell the mail provider to forget the site's sending domain while the row that
// names it is still there, then `applyTenantRemoval` (rows, files, `applied_at`).
//
// The video library of a site is not removed here. A library is the hoster's binding of one site
// to one library at the provider (BUNNY_VIDEO_LIBRARIES, ADR 039): whoever removes the site
// deletes that library there and takes the binding out. Rejected: deleting the videos one by one
// from here, which leaves an empty library and its keys behind and needs a provider call Mycel
// has no other use for.

import {
  errorFields,
  releaseSendingDomain,
  systemPrincipal,
  type BlobStore,
  type ErrorReporter,
  type Logger,
  type TenantRemovalResult,
  type UnitOfWork,
} from '@mycel/core';
import {
  applyTenantRemoval,
  pendingTenantRemovals,
  type createDb,
  type PlatformActor,
} from '@mycel/db';

export interface RemovalDeps {
  uow: UnitOfWork;
  operatorDb: ReturnType<typeof createDb>;
  blobs: BlobStore;
  /** Who the audit rows of an operator erasure name: `worker`, `cli`. */
  by: () => PlatformActor;
  log: Logger;
  errors?: ErrorReporter | undefined;
}

/** What one run removed of one site, and what it left at the video provider. */
export interface RemovedSite extends TenantRemovalResult {
  /** Videos in the site's library at the provider: the hoster deletes that library there. */
  videosLeft: number;
}

export interface RemovalRun {
  removed: RemovedSite[];
  /** Slugs of registered sites that are active again: left alone until suspended or revoked. */
  blocked: string[];
}

/**
 * Remove every registered site that is still there, or only `tenantId`. One site's failure does
 * not stop the others; the run throws afterwards, so the worker retries it.
 */
export async function removeRegisteredTenants(
  { uow, operatorDb, blobs, by, log, errors }: RemovalDeps,
  tenantId?: string
): Promise<RemovalRun> {
  const run: RemovalRun = { removed: [], blocked: [] };
  const failed: string[] = [];
  for (const removal of await pendingTenantRemovals(operatorDb)) {
    if (tenantId && removal.tenantId !== tenantId) continue;
    if (removal.blocked) {
      log.warn('tenant removal: the site is active again, left alone', {
        tenantId: removal.tenantId,
      });
      run.blocked.push(removal.slug);
      continue;
    }
    try {
      const videosLeft = removal.exists
        ? await uow.run(systemPrincipal(removal.tenantId, 'jobs:tenants.remove'), async (ctx) => {
            await releaseSendingDomain(ctx);
            return (await ctx.videos.list()).length;
          })
        : 0;
      const result = await applyTenantRemoval(operatorDb, blobs, removal, by());
      if (!result) continue;
      log.info('tenant removed', {
        tenantId: result.tenantId,
        rows: result.rows,
        files: result.files,
        operators: result.operators,
        videosLeft,
      });
      run.removed.push({ ...result, videosLeft });
    } catch (e) {
      log.warn('tenant removal failed', { tenantId: removal.tenantId, ...errorFields(e) });
      errors?.capture(e, { tenantId: removal.tenantId, job: 'tenants.remove' });
      failed.push(removal.tenantId);
    }
  }
  if (failed.length) throw new Error(`tenants.remove failed for ${failed.length} site(s)`);
  return run;
}
