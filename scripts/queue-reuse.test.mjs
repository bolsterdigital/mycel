// The queue reuses a PR run only on the exact tree with a passed newest run, and main reuses only
// the queue's passed newest run on the same commit; every other answer is a full run. A fake API stands in for GitHub, so the decision is tested without the network.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { decide } from './queue-reuse.mjs';

const sha = (c) => c.repeat(40);
const queue = {
  head_ref: `refs/heads/gh-readonly-queue/main/pr-7-${sha('b')}`,
  head_sha: sha('c'),
};
const world = (over = {}) => {
  const state = {
    head: sha('d'),
    trees: { [sha('c')]: 't1', [sha('d')]: 't1' },
    runs: [{ run_number: 3, status: 'completed', conclusion: 'success', html_url: 'u3' }],
    ...over,
  };
  return async (path) => {
    if (path === 'repos/o/r/pulls/7') return { head: { sha: state.head } };
    const commit = /git\/commits\/(\w+)$/.exec(path)?.[1];
    if (commit) return { tree: { sha: state.trees[commit] } };
    if (path.startsWith(`repos/o/r/actions/workflows/verify.yml/runs?head_sha=${state.head}`))
      return { workflow_runs: state.runs };
    throw new Error(`unexpected ${path}`);
  };
};
const run = (api, input = {}) =>
  decide({
    event: 'merge_group',
    mergeGroup: queue,
    workflow: 'verify.yml',
    repository: 'o/r',
    api,
    ...input,
  });

test('the same tree with a passed newest PR run is reused', async () => {
  assert.deepEqual(await run(world()), {
    reused: true,
    reason: `same tree as PR #7 head ${sha('d')}, whose verify.yml run passed`,
    run: 'u3',
  });
});

test('every other state runs in full', async () => {
  const refused = [
    [world(), { event: 'pull_request' }],
    [world(), { mergeGroup: { head_ref: 'refs/heads/main', head_sha: sha('c') } }],
    [world(), { mergeGroup: { ...queue, head_sha: 'nope' } }],
    [world({ head: undefined }), {}],
    [world({ trees: { [sha('c')]: 't2', [sha('d')]: 't1' } }), {}],
    [world({ trees: {} }), {}],
    [world({ runs: [] }), {}],
    [world({ runs: [{ run_number: 1, status: 'in_progress', conclusion: null }] }), {}],
    [
      world({
        runs: [
          { run_number: 3, status: 'completed', conclusion: 'success' },
          { run_number: 4, status: 'completed', conclusion: 'failure' },
        ],
      }),
      {},
    ],
  ];
  for (const [api, input] of refused) assert.equal((await run(api, input)).reused, false);
});

const landed = {
  id: 9,
  run_number: 5,
  status: 'completed',
  conclusion: 'success',
  html_url: 'u9',
  head_sha: sha('c'),
  event: 'merge_group',
  path: '.github/workflows/verify.yml',
  head_repository: { full_name: 'o/r' },
  head_branch: `gh-readonly-queue/main/pr-7-${sha('b')}`,
};
const gateJob = { name: 'verify', status: 'completed', conclusion: 'success' };
const main = (runs = [landed], jobs = [gateJob]) => {
  const query = `actions/workflows/verify.yml/runs?head_sha=${sha('c')}&event=merge_group`;
  return async (path) => {
    if (path.startsWith(`repos/o/r/${query}&`)) return { workflow_runs: runs };
    if (path.startsWith('repos/o/r/actions/runs/9/jobs?filter=latest')) return { jobs };
    throw new Error(`unexpected ${path}`);
  };
};
const push = (api, input = {}) =>
  run(api, {
    event: 'push',
    mergeGroup: undefined,
    ref: 'refs/heads/main',
    sha: sha('c'),
    ...input,
  });

test('main reuses the passed queue run on the same commit', async () => {
  assert.deepEqual(await push(main()), {
    reused: true,
    reason: 'the merge queue passed verify.yml on this commit',
    run: 'u9',
  });
});

test('main runs in full without a passed newest queue run of proven origin', async () => {
  const changed = (over) => main([{ ...landed, ...over }]);
  const refused = {
    'another branch': [main(), { ref: 'refs/heads/other' }],
    'a tag': [main(), { ref: 'refs/tags/main' }],
    'no commit': [main(), { sha: undefined }],
    'a schedule': [main(), { event: 'schedule' }],
    'a manual run': [main(), { event: 'workflow_dispatch' }],
    'a direct push': [main([])],
    'an empty answer': [async () => undefined],
    running: [changed({ status: 'in_progress', conclusion: null })],
    failed: [changed({ conclusion: 'failure' })],
    cancelled: [changed({ conclusion: 'cancelled' })],
    'a later red run': [main([landed, { ...landed, run_number: 6, conclusion: 'failure' }])],
    'another commit': [changed({ head_sha: sha('e') })],
    'another event': [changed({ event: 'pull_request' })],
    'another workflow': [changed({ path: '.github/workflows/other.yml' })],
    'a fork': [changed({ head_repository: { full_name: 'x/r' } })],
    'a deleted fork': [changed({ head_repository: null })],
    'a branch outside the queue': [changed({ head_branch: 'main' })],
    'a queue for another branch': [
      changed({ head_branch: `gh-readonly-queue/next/pr-7-${sha('b')}` }),
    ],
    'no gate job': [main([landed], [])],
    'a skipped gate job': [main([landed], [{ ...gateJob, conclusion: 'skipped' }])],
  };
  for (const [name, [api, input]] of Object.entries(refused)) {
    const answer = await push(api, input);
    assert.equal(answer.reused, false, name);
    assert.ok(answer.reason, name);
  }
});

test('the command answers false when GitHub cannot be reached, and still exits 0', () => {
  const dir = mkdtempSync(join(tmpdir(), 'mycel-reuse-'));
  try {
    writeFileSync(join(dir, 'event.json'), '{}');
    const result = spawnSync(process.execPath, ['scripts/queue-reuse.mjs', 'verify.yml'], {
      encoding: 'utf8',
      env: {
        ...process.env,
        GITHUB_API_URL: 'http://127.0.0.1:1',
        GITHUB_TOKEN: 'none',
        GITHUB_EVENT_NAME: 'push',
        GITHUB_EVENT_PATH: join(dir, 'event.json'),
        GITHUB_REF: 'refs/heads/main',
        GITHUB_SHA: sha('c'),
        GITHUB_REPOSITORY: 'o/r',
        GITHUB_OUTPUT: join(dir, 'output'),
        GITHUB_STEP_SUMMARY: join(dir, 'summary'),
      },
    });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readFileSync(join(dir, 'output'), 'utf8'), 'reused=false\nrun=\n');
    assert.match(readFileSync(join(dir, 'summary'), 'utf8'), /lookup failed .+ running in full/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
