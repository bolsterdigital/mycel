// What a run leaves behind for tenant `probe`, cleaned up by e2e.mjs once its processes are
// stopped. Kept here, like probe-fixtures.mjs, so the runner stays under the file-size ceiling.
//
// The worker planned a `mail.reconcile` per confirmation it sent, RECONCILE_LAG_MS ahead, and is
// gone before they fall due. Close probe's so they neither wait for the next run's worker nor
// crowd recovery.test's claim; its other jobs, hostname checks, stay.
//
// The export specs leave probe's archives behind (MY-317): every run asks for up to four, each a
// tar of all of probe's media, and the daily expiry only deletes them after the retention, when a
// worker happens to run on this database then. With one shared store per clone (`blobRoot`), a
// week of runs filled 83 GB of `.scratch/blob/exports`. So expire them as the daily job would on
// the day the last of them runs out: rows become `expired`, files go, nothing else is touched.
// Rejected: a temporary BLOB_DIR for the run (the seeded media must stay in the store the next
// run reuses), a shorter EXPORT_RETENTION_DAYS (the spec reads the 7 days on the page, and a day
// is still a day of archives), and deleting under `exports/` directly (rows would offer dead
// links).
//
// Both wait for the worker to be gone: on SIGTERM it finishes the job in hand, so an export it was
// building became ready, with its file, just after a cleanup that did not wait.

import { once } from 'node:events';

const WORKER_EXIT_MS = 30_000;

/**
 * `worker` is the run's worker process, already told to stop. Reads DATABASE_URL and the API's own
 * configuration; throws when the worker does not exit in time or the cleanup fails.
 */
export async function closeProbeWork(worker) {
  if (worker.exitCode === null && worker.signalCode === null)
    await once(worker, 'exit', { signal: AbortSignal.timeout(WORKER_EXIT_MS) });
  // Imported here, not above: e2e.mjs reports a missing build itself, before anything needs one.
  const { createDb, createTenantDirectory, expireExports } = await import('@mycel/db');
  const { closeTenantWork } = await import('@mycel/db/testing');
  const { blobStoreFor, loadConfig } = await import('@mycel/api/compose');
  const operatorDb = createDb(process.env.DATABASE_URL);
  const probe = await createTenantDirectory(operatorDb).findBySlug('probe');
  if (probe) {
    await closeTenantWork(operatorDb, [probe.id], { jobTypes: ['mail.reconcile'] });
    const config = loadConfig();
    const pastRetention = new Date(Date.now() + (config.EXPORT_RETENTION_DAYS + 1) * 86_400_000);
    await expireExports(operatorDb, blobStoreFor(config), probe.id, pastRetention);
  }
  await operatorDb.destroy();
}
