// Every third-party action in .github/workflows runs pinned to a full commit sha with its version
// as a comment (TODO #18b): a tag can be moved by whoever controls the action, a commit cannot,
// and release.yml runs with write access to packages and releases. Docker images in `run:` steps
// are pinned by tag and are out of scope here. verify.yml also runs with a read-only token, and
// every job of every workflow has a timeout (testing.md rule 2: a hung run must not hold a runner
// for the six-hour default). release.yml writes packages, so it counts as much as the gate does.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SHARDS } from '../e2e/shards.mjs';
import { readAll, readJson, walk } from '../lib/repo.mjs';

/** `[{ path, text }]` for every workflow, `path` as `<name>.yml`. */
const workflows = () =>
  readAll(walk('.github/workflows', { match: (p) => /\.ya?ml$/.test(p) })).map(
    ({ path, text }) => ({ path: path.slice('.github/workflows/'.length), text })
  );

test('every `uses:` is pinned to a commit sha with a version comment', () => {
  const unpinned = [];
  for (const { path: file, text } of workflows()) {
    text.split('\n').forEach((line, i) => {
      const m = /^\s*(?:-\s+)?uses:\s*(\S+)(.*)$/.exec(line);
      if (!m || m[1].startsWith('./')) return;
      if (!/@[0-9a-f]{40}$/.test(m[1]) || !/#\s*v\d/.test(m[2]))
        unpinned.push(`${file}:${i + 1} ${m[1]}`);
    });
  }
  assert.deepEqual(unpinned, []);
});

// These workflows use a deliberately small YAML shape: two-space jobs and literal run blocks.
// Execute the actual aggregator shell with dependency substitutions, rather than duplicating
// its decision in a JavaScript predicate that could pass while GitHub turns a missing job green.
const verifyWorkflow = () => workflows().find((w) => w.path === 'verify.yml').text;
const jobsOf = (text) =>
  Object.fromEntries(
    [
      ...text
        .split(/^jobs:\n/m)[1]
        .matchAll(/^  ([\w-]+):\n([\s\S]*?)(?=^  [\w-]+:\n|$(?![\s\S]))/gm),
    ].map(([, name, body]) => [name, body])
  );
const runBlock = (step) => {
  const body = /        run: \|\n((?:          .*\n|\n)+)/.exec(step)?.[1];
  assert.ok(body, 'literal executable run block');
  return body.replace(/^          /gm, '');
};
const stepsOf = (job) => job.split(/(?=^      - (?:name|uses|run):)/m).slice(1);

test('only explicitly allowed non-production jobs select the fake assist provider', () => {
  const allowed = ['unit', 'browsers'];
  for (const { path, text } of workflows()) {
    let outsideFixtures = text;
    for (const [name, job] of Object.entries(jobsOf(text))) {
      if (path === 'verify.yml' && allowed.includes(name)) {
        outsideFixtures = outsideFixtures.replace(job, '');
        const env = /^    env:\n([\s\S]*?)(?=^    steps:)/m.exec(job)?.[1];
        assert.ok(env, `${name}: job-level fixtures`);
        assert.match(env, /^      ASSIST_PROVIDER: fake$/m);
        assert.match(env, /^      VISION_PROVIDER: fake$/m);
        assert.match(env, /^      E2E_REQUIRED: '1'$/m);
        assert.doesNotMatch(job, /NODE_ENV:\s*['"]?production/);
      } else
        assert.doesNotMatch(job, /(ASSIST|VISION)_PROVIDER/, `${path}/${name}: production default`);
    }
    assert.doesNotMatch(
      outsideFixtures,
      /(ASSIST|VISION)_PROVIDER/,
      `${path}: no inherited fake provider`
    );
  }
});

test('local verify and CI cover every original command and both existing browser projects', () => {
  const { scripts } = readJson('package.json');
  const commands = [
    'format:check',
    'lint:deps',
    'lint:infra',
    'typecheck',
    'test:collect',
    'test',
    'build',
  ];
  assert.equal(scripts['verify:checks'], commands.map((name) => `npm run ${name}`).join(' && '));
  assert.equal(scripts.verify, 'npm run verify:checks && npm run test:e2e');
  assert.equal(scripts['test:e2e'], 'node scripts/e2e/e2e.mjs');
  const jobs = jobsOf(verifyWorkflow());
  // CI splits `verify:checks` over two runners: `unit` runs the tests, `checks` every other
  // command in the same order. Both lists follow the script, so a command added to it lands in
  // `checks` or fails here.
  const invoked = (job) =>
    runBlock(stepsOf(job).find((s) => /timeout-minutes: 12/.test(s)))
      .split('\n')
      .filter((line) => /^(npm|npx) /.test(line));
  assert.deepEqual(invoked(jobs.checks), [
    'npm ci',
    'npx playwright install --with-deps chromium',
    ...commands.filter((name) => name !== 'test').map((name) => `npm run ${name}`),
  ]);
  // The packages are built first: workspaces import each other through `dist`.
  assert.equal(
    scripts['build:packages'],
    'tsc -b packages/api packages/mcp packages/import-wordpress packages/chart'
  );
  for (const name of ['typecheck', 'build'])
    assert.match(scripts[name], /^npm run build:packages && /, name);
  assert.deepEqual(invoked(jobs.unit), [
    'npm ci',
    'npm run migrate -w @mycel/db',
    'npm run build:packages',
    'npm run test',
  ]);
  for (const name of ['checks', 'unit']) assert.doesNotMatch(jobs[name], /npm run test:e2e/);
  assert.match(jobs.checks, /Signed-off-by on every commit/);
  assert.match(jobs.checks, /Merged migrations are unchanged/);
  const projects = /project: \[([^\]]+)\]/.exec(jobs.browsers)[1].split(', ');
  const config = readAll(['apps/web/playwright.config.ts'])[0].text;
  assert.deepEqual(
    projects.sort(),
    [...config.matchAll(/name: '([^']+)'/g)].map((m) => m[1]).sort()
  );
  assert.deepEqual(projects, ['a11y', 'no-js']);
  // Every shard of the plan runs; a shard dimension without its flag would run all tests twice.
  const shards = /shard: \[([^\]]+)\]/.exec(jobs.browsers)[1].split(', ');
  assert.deepEqual(
    shards,
    SHARDS.map((_, i) => String(i + 1))
  );
  assert.match(jobs.browsers, /fail-fast: false/);
  const browser = runBlock(stepsOf(jobs.browsers).find((s) => /Build and run browser/.test(s)));
  assert.deepEqual(
    browser.split('\n').filter((line) => /^(npm|npx) /.test(line)),
    [
      'npm ci',
      'npx playwright install --with-deps chromium',
      'npm run migrate -w @mycel/db',
      'npm run build',
      'npm run test:e2e -- --project=${{ matrix.project }} --plan=${{ matrix.shard }} --reporter=list',
    ]
  );
});

// A slow Ubuntu mirror cost a whole job with no test red. The cached packages must arrive before
// the install, and a stalled cache must fall back to the download instead of eating the job.
test('browser system packages reach apt from a cache before the install, in every job that installs', () => {
  const jobs = jobsOf(verifyWorkflow());
  for (const name of ['checks', 'browsers']) {
    const steps = stepsOf(jobs[name]);
    const at = (pattern) => steps.findIndex((s) => pattern.test(s));
    const restore = at(/name: Restore browser system packages/);
    const hand = at(/name: Hand restored packages to apt/);
    const install = at(/playwright install --with-deps chromium/);
    const keep = at(/name: Keep downloaded packages for the cache/);
    assert.ok(restore >= 0 && restore < hand && hand < install && install < keep, name);
    assert.match(steps[restore], /SEGMENT_DOWNLOAD_TIMEOUT_MINS: '1'/);
    assert.match(steps[restore], /timeout-minutes: 2\b/);
    assert.match(steps[keep], /cache-hit != 'true'/);
    // `env.ImageOS` is empty in an expression: the key must name the image the job pins.
    assert.match(steps[restore], /key: browser-debs-ubuntu-24\.04-v\d+$/m);
  }
});

// Other refs read only what a run on main saved, so a main that reuses the queue's run still has
// to fill both caches, under the keys the other jobs restore, without running a package script.
test('a reused main keeps the shared caches filled, and runs no package script for it', () => {
  const jobs = jobsOf(verifyWorkflow());
  const job = jobs['main-caches'];
  assert.match(
    job,
    /^    needs: reuse\n    if: github\.event_name == 'push' && needs\.reuse\.outputs\.reused == 'true'\n/m
  );
  const key = /^          key: (.+)$/m;
  assert.equal(key.exec(job)[1], key.exec(jobs.checks)[1]);
  assert.match(job, /^          node-version-file: \.nvmrc\n          cache: npm$/m);
  const installs = [...job.matchAll(/npm ci.*$/gm)].map(([line]) => line);
  assert.deepEqual(installs, ['npm ci --ignore-scripts']);
  const steps = stepsOf(job);
  for (const [name, pattern] of [
    ['npm', /npm ci/],
    ['debs', /install-deps chromium/],
  ])
    assert.match(
      steps.find((s) => pattern.test(s)),
      /if: .*steps\.browser-debs\.outputs\.cache-hit != 'true'/,
      name
    );
});

test('checks install their measured-DOM runtime before running infrastructure gates', () => {
  const job = jobsOf(verifyWorkflow()).checks;
  const execution = stepsOf(job).find((s) => /timeout-minutes: 12/.test(s));
  const shell = runBlock(execution);
  // Model a fresh runner, not this machine's warm Playwright cache. Execute the real step
  // with external command stand-ins: npm ci clears the runtime, installation provisions it,
  // and verify needs it. A missing/late/failed install must never reach a green verification.
  const commands = `
    npm() {
      case "$*" in
        ci) rm -f chromium-ready ;;
        'run lint:infra') touch verify-ran; test -f chromium-ready || return 42 ;;
        run*) : ;;
        *) return 43 ;;
      esac
    }
    npx() {
      test "$*" = 'playwright install --with-deps chromium' || return 44
      touch chromium-ready
    }
  `;
  const install = 'npx playwright install --with-deps chromium';
  for (const [name, body, status] of [
    ['provisioned', shell, 0],
    ['missing', shell.replace(install, ':'), 42],
    ['late', shell.replace(install, ':') + '\n' + install, 42],
    ['failed', shell.replace(install, 'false'), 1],
  ]) {
    const dir = mkdtempSync(join(tmpdir(), 'mycel-ci-runtime-'));
    try {
      const result = spawnSync(
        'bash',
        ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', commands + body],
        { cwd: dir }
      );
      assert.equal(result.status, status, name);
      if (name === 'failed')
        assert.equal(spawnSync('test', ['-f', join(dir, 'verify-ran')]).status, 1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('protected verify rejects failure, cancellation, skipping and missing dependency results', () => {
  const jobs = jobsOf(verifyWorkflow());
  const required = ['reuse', 'checks', 'unit', 'browsers', 'security', 'image', 'compose'];
  assert.match(jobs.verify, /^    if: always\(\)$/m);
  const needs = /needs: \[([^\]]+)\]/.exec(jobs.verify)[1].split(', ');
  assert.deepEqual(needs.sort(), [...required].sort());
  // `main-caches` proves nothing, so it is the one job the gate does not wait for.
  assert.deepEqual(Object.keys(jobs).sort(), [...required, 'main-caches', 'verify'].sort());
  const shell = runBlock(jobs.verify);
  const execute = (results, reused = 'false') =>
    spawnSync('bash', [
      '--noprofile',
      '--norc',
      '-e',
      '-o',
      'pipefail',
      '-c',
      shell
        .replace(/\$\{\{ needs\.reuse\.outputs\.reused \}\}/g, reused)
        .replace(/\$\{\{ needs\.([\w-]+)\.result \}\}/g, (_, name) => results[name] ?? ''),
    ]).status;
  const green = Object.fromEntries(required.map((name) => [name, 'success']));
  assert.equal(execute(green), 0);
  for (const name of required) {
    for (const result of ['failure', 'cancelled', 'skipped', '', undefined]) {
      assert.notEqual(execute({ ...green, [name]: result }), 0, `${name}: ${result}`);
    }
  }
  // A reused run: the layer jobs skip, and only a green `reuse` that answered true passes.
  const skipped = Object.fromEntries(required.map((name) => [name, 'skipped']));
  assert.equal(execute({ ...skipped, reuse: 'success' }, 'true'), 0);
  for (const result of ['failure', 'cancelled', 'skipped', ''])
    assert.notEqual(execute({ ...skipped, reuse: result }, 'true'), 0, `reuse: ${result}`);
  for (const reused of ['false', '', 'True', 'yes'])
    assert.notEqual(execute({ ...skipped, reuse: 'success' }, reused), 0, `reused: ${reused}`);
});

test('in verify.yml every layer runs unless reuse answered true, and only reuse reads runs', () => {
  const jobs = jobsOf(verifyWorkflow());
  const gated = /^    needs: reuse\n    if: needs\.reuse\.outputs\.reused != 'true'\n/m;
  for (const name of ['checks', 'unit', 'browsers', 'security', 'image'])
    assert.match(jobs[name], gated);
  assert.match(jobs.compose, /^    needs: image$/m);
  assert.doesNotMatch(jobs.reuse, /^    (needs|if):/m);
  assert.match(jobs.reuse, /run: node scripts\/queue-reuse\.mjs verify\.yml$/m);
  for (const [name, job] of Object.entries(jobs))
    if (name !== 'reuse') assert.doesNotMatch(job, /actions: read|pull-requests: read/, name);
});

test('layer jobs own services and reserve time for unconditional, distinct retained evidence', () => {
  const jobs = jobsOf(verifyWorkflow());
  assert.match(jobs.unit, /image: rustfs\/rustfs:1\.0\.7/);
  assert.doesNotMatch(jobs.browsers, /rustfs|BLOB_S3/);
  // No test runs in `checks`, so a database there could only hide one that does.
  assert.doesNotMatch(jobs.checks, /services:|rustfs|BLOB_S3|DATABASE_URL|^    env:/m);
  for (const key of [
    'ENDPOINT',
    'REGION',
    'BUCKET',
    'ACCESS_KEY_ID',
    'SECRET_ACCESS_KEY',
    'FORCE_PATH_STYLE',
  ])
    assert.match(jobs.unit, new RegExp(`^      BLOB_S3_${key}: .+$`, 'm'));
  for (const name of ['unit', 'browsers']) {
    assert.match(
      jobs[name],
      /^      DATABASE_URL: postgres:\/\/mycel:mycel@localhost:5432\/mycel$/m
    );
    assert.match(jobs[name], /^      APP_DATABASE_URL: postgres:\/\/mycel_app:/m);
    assert.match(jobs[name], /^      AUTH_DATABASE_URL: postgres:\/\/mycel_authenticator:/m);
  }
  const names = [];
  for (const name of ['checks', 'unit', 'browsers']) {
    const job = jobs[name];
    assert.match(job, /^    runs-on: ubuntu-24\.04$/m);
    assert.match(job, /^    timeout-minutes: 15$/m);
    if (name !== 'checks')
      assert.match(job, /^    services:\n      postgres:\n        image: postgres:16\.15-alpine/m);
    // Only the reuse gate may precede a layer: no shared services, database or evidence.
    assert.doesNotMatch(
      job.replace(/^    needs: reuse\n    if: .+\n/m, ''),
      /container:|environment:|needs:|continue-on-error/
    );
    const steps = stepsOf(job);
    const execution = steps.find((s) => /timeout-minutes: 12/.test(s));
    assert.ok(execution, `${name}: bounded execution includes install, migration and test`);
    const upload = steps.find((s) => /uses: actions\/upload-artifact@/.test(s));
    assert.match(upload, /if: always\(\)/);
    assert.match(upload, /timeout-minutes: 1/);
    assert.match(upload, /retention-days: 7/);
    assert.match(upload, /include-hidden-files: true/);
    assert.match(upload, /if-no-files-found: error/);
    assert.match(upload, /\.scratch\/ci\//);
    if (name === 'browsers') assert.match(upload, /apps\/web\/test-results\//);
    names.push(/          name: (.+)/.exec(upload)[1]);
    // Run the actual blocks under the selected Bash, including dynamic PS4, xtrace and
    // errexit. Only external dependency commands are inert: a local warm cache must not be
    // needed to exercise success, explicit exit and implicit command failure on each platform.
    const shell = runBlock(execution)
      .replaceAll('${{ matrix.project }}', 'a11y')
      .replaceAll('${{ matrix.shard }}', '1');
    assert.match(shell, /^PS4='\+ \$\(date -u \+%FT%TZ\) '$/m);
    assert.match(shell, /^set -x$/m);
    const commands = [...shell.matchAll(/^(?:npm|npx) .+$/gm)].map(([command]) => command);
    assert.ok(commands.length > 0);
    for (const [status, failure] of [
      [0, ''],
      [23, 'exit 23'],
      [1, 'false'],
    ]) {
      const dir = mkdtempSync(join(tmpdir(), 'mycel-ci-evidence-'));
      try {
        let commandIndex = 0;
        const probe = shell.replace(/^(?:npm|npx) .+$/gm, (command) => {
          const printed = `printf '%s\\n' '${command.replaceAll("'", "'\\''")}'`;
          return commandIndex++ === 0 && failure
            ? `${printed}; printf 'controlled dependency failure\\n'; ${failure}`
            : printed;
        });
        const result = spawnSync(
          'bash',
          ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', probe],
          { cwd: dir, encoding: 'utf8' }
        );
        assert.equal(result.status, status, `${name}: ${failure || 'success'}`);
        const log = readFileSync(
          join(dir, '.scratch/ci', name === 'browsers' ? 'browser-a11y-1.log' : `${name}.log`),
          'utf8'
        );
        assert.equal(log, result.stdout, 'uploader retains the exact complete execution output');
        assert.equal(result.stderr, '', 'all tracing and errors are captured in the retained log');
        assert.match(log, /\+ \d{4}-\d{2}-\d{2}T.* printf/);
        for (const command of status === 0 ? commands : commands.slice(0, 1))
          assert.ok(log.includes(`\n${command}\n`), `${name}: retained command ${command}`);
        if (status !== 0) assert.match(log, /controlled dependency failure/);
        const label = name === 'browsers' ? 'browser' : name;
        assert.match(
          log,
          new RegExp(`\\n\\d{4}-\\d{2}-\\d{2}T[^\\n]+ ${label} exit=${status}\\n$`)
        );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  }
  assert.equal(new Set(names).size, 3);
  assert.ok(names.some((name) => name.includes('${{ matrix.project }}-${{ matrix.shard }}')));
});

/** The jobs of a workflow's text, each with its indented body; the first line names it. */
const jobBodies = (text) => text.split(/^jobs:\n/m)[1].split(/^(?=  [\w-]+:\n)/m);

/** The jobs without a job-level timeout; a step's `timeout-minutes` is indented further. */
const withoutTimeout = (text) =>
  jobBodies(text)
    .filter((job) => !/^    timeout-minutes: \d+$/m.test(job))
    .map((job) => job.split(':')[0].trim());

test('verify.yml runs with a read-only token', () => {
  const workflow = workflows().find((w) => w.path === 'verify.yml').text;
  assert.match(workflow, /^permissions:\n  contents: read\n/m);
});

test('every job of every workflow has a timeout', () => {
  const found = workflows();
  assert.ok(found.length >= 4, `found ${found.length} workflows`);
  const without = found.flatMap(({ path, text }) =>
    withoutTimeout(text).map((job) => `${path}: ${job}`)
  );
  assert.deepEqual(without, []);
  const verify = found.find((w) => w.path === 'verify.yml').text;
  assert.ok(jobBodies(verify).length >= 4, 'found the jobs of verify.yml');
});

test('a job with only a step timeout has no timeout', () => {
  const text = [
    'jobs:',
    '  covered:',
    '    timeout-minutes: 5',
    '    steps:',
    '      - run: a',
    '  bare:',
    '    steps:',
    '      - run: b',
    '        timeout-minutes: 3',
    '',
  ].join('\n');
  assert.deepEqual(withoutTimeout(text), ['bare']);
});

test('the merge gate audits runtime dependencies and the weekly run audits the whole tree', () => {
  // Owner decision 2026-11-17: tooling advisories report, they do not block. Without the weekly
  // run the narrowed gate would leave the development tree unaudited.
  const security = jobsOf(verifyWorkflow()).security;
  assert.match(security, /^        run: npm audit --omit=dev --audit-level=high$/m);
  const weekly = workflows().find((w) => w.path === 'dependency-audit.yml')?.text;
  assert.ok(weekly, 'dependency-audit.yml exists');
  assert.match(weekly, /^  schedule:\n    - cron: /m);
  assert.match(weekly, /^        run: npm audit --audit-level=high$/m);
  assert.doesNotMatch(weekly, /--omit|continue-on-error/);
});
