// Tail cells disappeared when a growing corpus shared one six-minute measurement step.
// Prove coverage and bounded serial work together; extending the deadline hides growth.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { matrix, selectRoutes } from './matrix.mjs';
import { sourceContract, expectedShards } from './evidence.mjs';

const source = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const manifest = JSON.parse(source('apps/web/e2e/quality-corpus.json'));
const contract = (matrixSource = source('scripts/quality/matrix.mjs')) =>
  sourceContract({
    corpus: JSON.stringify(manifest),
    seed: source('scripts/e2e/e2e.mjs'),
    matrixSource,
    workflow: source('.github/workflows/frontend-quality.yml'),
    lock: source('package-lock.json'),
  });

test('every matrix bounds each serial shard while retaining every original cell exactly once', () => {
  const old = source('scripts/quality/fixtures/pre-partition/matrix.source');
  for (const event of ['pull_request', 'push', 'merge_group', 'schedule', 'workflow_dispatch']) {
    const before = expectedShards(contract(old), event);
    const after = expectedShards(contract(), event);
    assert.ok(after.every((shard) => shard.ids.length > 0 && shard.ids.length <= 2));
    const ids = after.flatMap((shard) => shard.ids);
    assert.equal(new Set(ids).size, ids.length);
    assert.deepEqual(ids.sort(), before.flatMap((shard) => shard.ids).sort());
    assert.equal(new Set(after.map((shard) => shard.name)).size, after.length);
    for (const shard of matrix(event).include) {
      const entries =
        shard.scope === 'admin'
          ? manifest.admin.routes
          : Object.entries(manifest.public)
              .filter(([, entry]) => (entry.set ?? 'default') === shard.scope)
              .map(([name]) => ({ name, indexable: true }));
      assert.deepEqual(
        selectRoutes(entries, shard.scope, shard.routes).map((entry) => entry.name),
        shard.routes.split(',')
      );
    }
  }
  const previous = contract(source('scripts/quality/fixtures/scheduled-partition.source'));
  assert.deepEqual(
    expectedShards(previous, 'pull_request'),
    expectedShards(contract(old), 'pull_request')
  );
  assert.deepEqual(expectedShards(previous, 'schedule'), expectedShards(contract(), 'schedule'));
});

test('route selection rejects missing, duplicate and cross-scope routes', () => {
  const entries = [
    { name: 'campaign', indexable: true },
    { name: 'native-editor', indexable: false },
    { name: 'search', indexable: false, publicNoindex: true },
  ];
  assert.deepEqual(selectRoutes(entries, 'admin', 'native-editor'), [entries[1]]);
  assert.deepEqual(selectRoutes(entries, 'default', ''), entries);
  for (const routes of [
    'missing',
    'native-editor,missing',
    'native-editor,native-editor',
    'campaign',
    'search',
  ])
    assert.throws(() => selectRoutes(entries, 'admin', routes));
});

test('workflow selects its routes and gives every retained shard a unique expected name', () => {
  const workflow = source('.github/workflows/frontend-quality.yml');
  const template = /name: (quality-summary-.+)$/m.exec(workflow)?.[1];
  const jobTemplate = /name: (measure \(.+\))$/m.exec(workflow)?.[1];
  assert.ok(template && jobTemplate);
  assert.match(workflow, /npm run quality -- --route=\$\{\{ matrix.routes \}\}/);
  assert.match(workflow, /id: measurement\n        timeout-minutes: 6/);
  const render = (template, shard) =>
    template.replace(/\$\{\{(.*?)\}\}/g, (_, expression) =>
      String(
        runInNewContext(expression, {
          matrix: shard,
          format: (pattern, part) => pattern.replace('{0}', part),
        })
      )
    );
  for (const event of ['pull_request', 'schedule', 'workflow_dispatch']) {
    const shards = matrix(event).include;
    const jobs = shards.map((shard) => render(jobTemplate, shard));
    assert.equal(new Set(jobs).size, jobs.length);
    for (const profile of ['mobile', 'desktop'])
      assert.ok(jobs.includes(`measure (default, nl, ${profile}, fresh)`));
    const actual = shards.map((shard) => render(template, shard));
    assert.equal(new Set(actual).size, actual.length);
    assert.deepEqual(
      actual,
      expectedShards(contract(), event).map((shard) => shard.name)
    );
  }
});

test('PR set covers both public profiles; scheduled/manual expand locale, cache and admin', () => {
  const pr = matrix('pull_request').include;
  assert.ok(
    pr.every((cell) => cell.scope === 'default' && cell.locale === 'nl' && cell.cache === 'fresh')
  );
  assert.deepEqual(new Set(pr.map((cell) => cell.profile)), new Set(['mobile', 'desktop']));
  assert.deepEqual(matrix('schedule'), matrix('workflow_dispatch'));
  // The merge queue measures what the PR measured, never less and never the full set.
  assert.deepEqual(matrix('merge_group'), matrix('pull_request'));
  for (const scope of ['default', 'admin', 'demo'])
    for (const locale of ['nl', 'en'])
      for (const profile of ['mobile', 'desktop'])
        assert.ok(
          matrix('schedule').include.some(
            (c) => c.scope === scope && c.locale === locale && c.profile === profile
          )
        );
  assert.ok(matrix('schedule').include.some((c) => c.cache === 'warm'));
  const demo = matrix('schedule').include.filter((c) => c.scope === 'demo');
  assert.equal(demo.length, 8);
  assert.ok(demo.every((c) => c.cache === 'fresh'));
  const ids = (event) => expectedShards(contract(), event).flatMap((s) => s.ids);
  assert.ok(!ids('pull_request').some((id) => id.startsWith('demo-')));
  assert.equal(ids('schedule').filter((id) => id.startsWith('demo-')).length, 8);
  assert.equal(ids('schedule').filter((id) => id.startsWith('wideArticle-')).length, 4);
});
