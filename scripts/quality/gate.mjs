// Reuse the retained-report validator instead of trusting observation job colour. The gate
// binds every report to this attempt; artifacts from an earlier rerun cannot fill a hole.
import { readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { consumeRun, sourceContract } from './evidence.mjs';
import { matrix } from './matrix.mjs';

// enforcement.json is the only source of the deadline. A `null` deadline means "not enforced
// until a date is set": on 2026-10-27 the 2026-11-09 deadline was suspended until the product
// matrix has been fully green once, after which a new date is proposed in a reviewed change.
// Rejected: pinning the date here as well, because two copies drift and the suspension would
// need a code change instead of a policy change. Broken evidence still blocks while suspended.
// An early-activation record names runs and a review of the repository the gate runs in
// (GITHUB_REPOSITORY in Actions); a hard-coded slug was rejected because a fork would then
// accept records that point at someone else's runs.
export function enforcement(policy, now, repository = process.env.GITHUB_REPOSITORY) {
  const deadline = policy?.deadline;
  if (
    (deadline !== null &&
      (typeof deadline !== 'string' || !Number.isFinite(Date.parse(deadline)))) ||
    !Number.isFinite(Date.parse(now))
  )
    throw new Error('invalid-enforcement-policy-or-clock');
  const early = policy.earlyActivation;
  if (early !== null) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repository ?? '')) throw new Error('unknown-repository');
    const origin = `https://github.com/${repository.replace(/\./g, '\\.')}`;
    if (
      !early ||
      !Number.isFinite(Date.parse(early.at)) ||
      (deadline !== null && Date.parse(early.at) >= Date.parse(deadline)) ||
      !/^[a-f0-9]{40}$/.test(early.candidateSha) ||
      !/^[a-f0-9]{64}$/.test(early.fixtureHash) ||
      !Array.isArray(early.runs) ||
      early.runs.length !== 2 ||
      new Set(early.runs).size !== 2 ||
      !early.runs.every((url) => new RegExp(`^${origin}/actions/runs/\\d+$`).test(url)) ||
      !new RegExp(`^${origin}/pull/\\d+#pullrequestreview-\\d+$`).test(early.review)
    )
      throw new Error('invalid-early-activation-record');
  }
  const from = early?.at ?? deadline;
  return from !== null && Date.parse(now) >= Date.parse(from);
}

// `reused` is the answer that an earlier run of this workflow passed this gate on the same files:
// in the queue the PR head's run on the same tree, on main the queue's run on the same commit
// (scripts/queue-reuse.mjs). The jobs then measured nothing on purpose, so the gate checks that
// they and the prepared matrix are as expected and that the event is one of those two, and
// validates no shards. Rejected: re-reading the earlier run's shards here, which that run's own
// gate already validated.
export function gate({ run, load, needs, downloadOutcome, policy, now, repository, reused }) {
  const enforced = enforcement(policy, now, repository);
  const issues = [];
  if (reused) {
    if (!['merge_group', 'push'].includes(run.event)) issues.push('reuse-outside-queue-or-main');
    if (!/^https:\/\/\S+\/actions\/runs\/\d+$/.test(reused)) issues.push('reuse-without-run');
  } else if (downloadOutcome !== 'success') issues.push('artifact-download-non-success');
  if (!['push', 'pull_request', 'merge_group', 'schedule', 'workflow_dispatch'].includes(run.event))
    issues.push('unsupported-event');
  if (needs.prepare?.result !== 'success' || needs.measure?.result !== 'success')
    issues.push('prepare-or-measure-non-success');
  try {
    if (
      JSON.stringify(JSON.parse(needs.prepare.outputs.matrix)) !== JSON.stringify(matrix(run.event))
    )
      issues.push('unexpected-prepared-matrix');
  } catch {
    issues.push('missing-prepared-matrix');
  }
  if (reused)
    return {
      schemaVersion: 1,
      now,
      enforced,
      measured: 'reused',
      blocks: issues.length > 0,
      issues: [...new Set(issues)],
      reused,
      report: { expected: 0, present: 0, samples: 0 },
    };
  const report = consumeRun({ ...run, status: 'completed', conclusion: 'success' }, (artifact) => {
    const summary = load(artifact);
    if (
      summary.workflow?.runId !== String(run.id) ||
      summary.workflow?.attempt !== String(run.attempt)
    )
      throw new Error('wrong-run-or-attempt');
    return summary;
  });
  issues.push(...report.issues.map((issue) => issue.reason));
  if (!report.expected || report.expected !== report.present) issues.push('incomplete-matrix');
  const measured = issues.length ? 'not-measured' : report.state;
  return {
    schemaVersion: 1,
    now,
    enforced,
    measured,
    // Broken evidence fails even during calibration. Actual measured non-pass stays visible
    // during calibration and blocks once the policy deadline or a registered early activation
    // applies; with a suspended (null) deadline it is reported but does not block.
    blocks: issues.length > 0 || (enforced && measured !== 'pass'),
    issues: [...new Set(issues)],
    report,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = process.argv[2];
  const out = process.argv[3];
  const source = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
  const contract = sourceContract({
    corpus: source('apps/web/e2e/quality-corpus.json'),
    seed: source('scripts/e2e/e2e.mjs'),
    matrixSource: source('scripts/quality/matrix.mjs'),
    workflow: source('.github/workflows/frontend-quality.yml'),
    lock: source('package-lock.json'),
  });
  let artifacts = [];
  try {
    artifacts = readdirSync(root).map((name) => ({ name, path: join(root, name, 'summary.json') }));
  } catch {
    // No download is a missing matrix, never an empty successful set.
  }
  const result = gate({
    run: {
      id: process.env.GITHUB_RUN_ID,
      attempt: process.env.GITHUB_RUN_ATTEMPT,
      event: process.env.GITHUB_EVENT_NAME,
      headSha: process.env.GITHUB_SHA,
      measuredSha: process.env.GITHUB_SHA,
      contract,
      artifacts,
    },
    load: (artifact) => JSON.parse(readFileSync(artifact.path, 'utf8')),
    needs: JSON.parse(process.env.QUALITY_NEEDS),
    downloadOutcome: process.env.QUALITY_DOWNLOAD_OUTCOME,
    policy: JSON.parse(readFileSync(new URL('./enforcement.json', import.meta.url), 'utf8')),
    now: new Date().toISOString(),
    repository: process.env.GITHUB_REPOSITORY,
    reused:
      process.env.QUALITY_REUSED === 'true' ? process.env.QUALITY_REUSED_RUN || 'missing' : null,
  });
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'summary.json'), JSON.stringify(result, null, 2));
  const text =
    `Frontend quality: **${result.measured}**. Enforced: **${result.enforced}**.\n\n` +
    (result.reused ? `Reused: ${result.reused}.\n\n` : '') +
    `Cells: ${result.report.present}/${result.report.expected}. Samples: ${result.report.samples}.\n\n` +
    `Evidence issues: ${result.issues.join(', ') || 'none'}.\n`;
  writeFileSync(join(out, 'summary.md'), text);
  console.log(text);
  if (result.blocks) process.exitCode = 1;
}
