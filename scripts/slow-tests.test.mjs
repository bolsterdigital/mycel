// The reporter names a test over half of its own limit and stays silent about the rest, in a real
// Vitest run over `scripts/fixtures/slow-tests`, so a Vitest upgrade that moves the limit or the
// duration in its reporter API fails here instead of ending the warnings without a word.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { ROOT } from './lib/repo.mjs';
import { closeToLimit, report } from './slow-tests.mjs';

const execFileAsync = promisify(execFile);
const slow = (over) => ({ file: 'a.test.ts', line: 3, name: 'a', ms: 10, limit: 100, ...over });

test('names a test over half of its own limit, the closest to its limit first', () => {
  const tests = [
    slow({ name: 'at half', ms: 50 }),
    slow({ name: 'over', ms: 60 }),
    slow({ name: 'slower, with room', ms: 400, limit: 1000 }),
    slow({ name: 'closest', ms: 90 }),
    slow({ name: 'no limit', ms: 90, limit: 0 }),
  ];
  assert.deepEqual(
    closeToLimit(tests).map((t) => t.name),
    ['closest', 'over']
  );
  assert.deepEqual(report([]), []);
});

test('escapes a name in the workflow command', () => {
  const [, line] = report([slow({ file: 'a,b.test.ts', name: '100%\n::error::x', ms: 60 })], {
    github: true,
  });
  assert.equal(
    line,
    '::warning file=a%2Cb.test.ts,line=3,title=Test close to its time limit::' +
      '100%25%0A::error::x: 60 ms of 100 ms'
  );
});

test('a real run warns about the test that is over, by its own limit, and still passes', async () => {
  const run = async (env) => {
    const { stdout } = await execFileAsync(
      process.execPath,
      [
        join(ROOT, 'node_modules/vitest/vitest.mjs'),
        'run',
        '--root',
        'scripts/fixtures/slow-tests',
      ],
      { cwd: ROOT, env: { ...process.env, ...env } }
    );
    return stdout.split('\n').filter((l) => /over\.test\.mjs:|::warning/.test(l));
  };
  const [local, github] = await Promise.all([
    run({ GITHUB_ACTIONS: '' }),
    run({ GITHUB_ACTIONS: 'true' }),
  ]);
  assert.equal(local.length, 2, local.join('\n'));
  assert.match(
    local.join('\n'),
    /over\.test\.mjs:\d+ limits > is over the default limit: \d+ ms of 4000 ms/
  );
  assert.match(
    local.join('\n'),
    /over\.test\.mjs:\d+ limits > is over its own limit: \d+ ms of 6000 ms/
  );
  assert.equal(github.length, 2, github.join('\n'));
  for (const line of github) assert.match(line, /^::warning file=over\.test\.mjs,line=\d+,/);
});
