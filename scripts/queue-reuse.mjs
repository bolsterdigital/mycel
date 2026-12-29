// Answers whether a run may lean on an earlier run of the same workflow instead of repeating it.
// Two cases, each on identical files:
// - a merge queue run whose commit has exactly the tree of the PR head reuses that head's passed
//   pull_request run: the queue builds one entry at a time, so an up-to-date PR yields a
//   queue commit with the same files, and running the same checks on them twice cost ten to
//   fifteen minutes per merge;
// - a push to main reuses the passed merge_group run on the same commit: the queue fast-forwards
//   main to the very commit it tested, so the run on main repeated it.
// Every doubt (another event or branch, no PR number, another tree, no completed successful run,
// an unexpected origin, an API error) answers "not reused" and the workflow runs in full; nothing
// here can turn a check green on its own. A manual run (workflow_dispatch) is always a full one.
// Rejected: a ruleset bypass for non-overlapping PRs (weakens the protection and needs a
// path-overlap judgement), skipping on a path comparison with an older main (main may have moved
// under the same paths in ways a diff of names does not show), and dropping the push trigger (a
// commit that reached main around the queue would then never be tested).

import { appendFileSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SHA = /^[0-9a-f]{40}$/;
const QUEUE_BRANCH = /^gh-readonly-queue\/main\/pr-\d+-[0-9a-f]{40}$/;
/** The job in each workflow that judges all others; a run without its success proves nothing. */
const GATES = { 'verify.yml': 'verify', 'frontend-quality.yml': 'frontend-quality' };

// The newest run decides: a later red or running one is not hidden by an older green one. A rerun
// keeps its run number and shows its newest attempt, so it counts as well.
const newest = (runs) =>
  [...(runs?.workflow_runs ?? [])].sort((a, b) => b.run_number - a.run_number)[0];
const passed = (run) => run?.status === 'completed' && run?.conclusion === 'success';

/**
 * @param {{ event: string, mergeGroup?: { head_ref?: string, head_sha?: string }, ref?: string,
 *   sha?: string, workflow: string, repository: string,
 *   api: (path: string) => Promise<any> }} input
 */
export async function decide(input) {
  if (input.event === 'merge_group') return fromPullRequest(input);
  if (input.event === 'push') return fromQueue(input);
  return { reused: false, reason: `event ${input.event}, not a queue run or a push to main` };
}

async function fromPullRequest({ mergeGroup, workflow, repository, api }) {
  const pr = /\/pr-(\d+)-[0-9a-f]{40}$/.exec(mergeGroup?.head_ref ?? '')?.[1];
  if (!pr || !SHA.test(mergeGroup?.head_sha ?? ''))
    return { reused: false, reason: 'no PR number or commit in the queue ref' };
  const head = (await api(`repos/${repository}/pulls/${pr}`))?.head?.sha;
  if (!SHA.test(head ?? '')) return { reused: false, reason: `PR #${pr} has no head` };
  const tree = async (sha) => (await api(`repos/${repository}/git/commits/${sha}`))?.tree?.sha;
  const [queueTree, headTree] = await Promise.all([tree(mergeGroup.head_sha), tree(head)]);
  if (!queueTree || queueTree !== headTree)
    return { reused: false, reason: `the queue commit is not the tree of PR #${pr} head ${head}` };
  const latest = newest(
    await api(
      `repos/${repository}/actions/workflows/${workflow}/runs?head_sha=${head}&event=pull_request&per_page=20`
    )
  );
  if (!passed(latest))
    return { reused: false, reason: `no passed ${workflow} run on PR #${pr} head ${head}` };
  return {
    reused: true,
    reason: `same tree as PR #${pr} head ${head}, whose ${workflow} run passed`,
    run: latest.html_url,
  };
}

async function fromQueue({ ref, sha, workflow, repository, api }) {
  if (ref !== 'refs/heads/main' || !SHA.test(sha ?? ''))
    return { reused: false, reason: 'not a push of a commit to main' };
  const latest = newest(
    await api(
      `repos/${repository}/actions/workflows/${workflow}/runs?head_sha=${sha}&event=merge_group&per_page=20`
    )
  );
  if (!passed(latest))
    return { reused: false, reason: `no passed ${workflow} queue run on ${sha}` };
  // The query already asks for these; the answer is checked because a filter GitHub ignores
  // would otherwise hand over a run of another commit, event, workflow or repository.
  if (
    latest.head_sha !== sha ||
    latest.event !== 'merge_group' ||
    latest.path !== `.github/workflows/${workflow}` ||
    latest.head_repository?.full_name !== repository ||
    !QUEUE_BRANCH.test(latest.head_branch ?? '')
  )
    return { reused: false, reason: `run ${latest.html_url} is not the queue's run on ${sha}` };
  const gate = GATES[workflow];
  const { jobs = [] } =
    (await api(`repos/${repository}/actions/runs/${latest.id}/jobs?filter=latest&per_page=100`)) ??
    {};
  if (!gate || !jobs.some((job) => job.name === gate && passed(job)))
    return { reused: false, reason: `run ${latest.html_url} has no passed gate job` };
  return {
    reused: true,
    reason: `the merge queue passed ${workflow} on this commit`,
    run: latest.html_url,
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const workflow = process.argv[2];
  const base = process.env.GITHUB_API_URL ?? 'https://api.github.com';
  const api = async (path) => {
    const response = await fetch(`${base}/${path}`, {
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
        'x-github-api-version': '2022-11-28',
      },
    });
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
    return response.json();
  };
  let result;
  try {
    const payload = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
    result = await decide({
      event: process.env.GITHUB_EVENT_NAME,
      mergeGroup: payload.merge_group,
      ref: process.env.GITHUB_REF,
      sha: process.env.GITHUB_SHA,
      workflow,
      repository: process.env.GITHUB_REPOSITORY,
      api,
    });
  } catch (error) {
    result = { reused: false, reason: `lookup failed (${error.message}), running in full` };
  }
  const line = `Reuse of an earlier run: **${result.reused}**, ${result.reason}${result.run ? ` (${result.run})` : ''}.`;
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `reused=${result.reused}\nrun=${result.run ?? ''}\n`);
}
