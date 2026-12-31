// Caddyfile.ci may differ from the production Caddyfile only in TLS lines (TODO #18a), so the CI
// compose proof tests the routing that production runs: which paths are closed from outside,
// where requests go and which headers they carry. Comments and blank lines are free; every other
// line must be equal once lines naming `tls`, `on_demand` or `local_certs` are set aside.
// Rejected: generating Caddyfile.ci from Caddyfile in CI, which hides the file a reader compares.

import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const read = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');
const TLS = /\b(tls|on_demand|local_certs)\b/;

/** The directive lines of a Caddyfile, without comments and blank lines. */
const directives = (text) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

/** Every directive line that differs and is not a TLS line; empty when only TLS differs. */
export function routingDiff(production, ci) {
  const a = directives(production).filter((l) => !TLS.test(l));
  const b = directives(ci).filter((l) => !TLS.test(l));
  const diff = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++)
    if (a[i] !== b[i]) diff.push(`line ${i + 1}: ${a[i] ?? '(none)'} | ${b[i] ?? '(none)'}`);
  return diff;
}

const production = read('Caddyfile');
const ci = read('Caddyfile.ci');

test('the CI Caddyfile routes exactly like production', () => {
  assert.deepEqual(routingDiff(production, ci), []);
});

test('production issues on demand after asking the application; CI only adds its own CA', () => {
  assert.match(production, /^\s*ask http:\/\/\{\$WEB_ADDRESS\}\/internal\/hostnames\/allowed$/m);
  assert.match(production, /^\s*on_demand$/m);
  assert.doesNotMatch(directives(production).join('\n'), /local_certs|tls internal/);
  assert.match(ci, /^\s*local_certs$/m);
  assert.match(ci, /^\s*on_demand$/m);
});

test('a quiet connection is closed after a minute, so open ones do not pile up', () => {
  const lines = directives(production);
  const at = lines.indexOf('timeouts {');
  assert.equal(lines[at - 1], 'servers {');
  assert.equal(lines[at + 1], 'idle 1m');
});

test('web, api and worker listen on different ports, and Caddy dials the one of web', () => {
  const compose = read('../../compose.yml');
  const service = (name) => compose.match(new RegExp(`^  ${name}:\\n(?:(?:    .*)?\\n)+`, 'm'))[0];
  const port = (name) => service(name).match(/^ {6}PORT: '(\d+)'$/m)?.[1];
  const ports = ['web', 'api', 'worker'].map(port);
  assert.ok(ports.every(Boolean), String(ports));
  assert.equal(new Set(ports).size, 3, String(ports));
  assert.match(service('caddy'), new RegExp(`^ {6}WEB_ADDRESS: web:${port('web')}$`, 'm'));
  assert.ok(directives(production).includes('reverse_proxy {$WEB_ADDRESS}'));
  assert.ok(directives(production).includes(`reverse_proxy api:${port('api')}`));
});

test('the log leaves out the key in a personal podcast address, which opens the feed', () => {
  const rule = directives(production).find((l) => l.startsWith('request>uri regexp '));
  const [, , pattern, replacement] = rule.split(' ');
  assert.equal(
    '/_podcast/personal/c2VjcmV0.bWFj/feed.xml'.replace(new RegExp(pattern), replacement),
    '/_podcast/personal/-/feed.xml'
  );
});

test('the paths that must stay closed from outside answer 404', () => {
  const lines = directives(production);
  assert.ok(lines.includes('@internal path /internal/* /readyz /metrics'));
  assert.ok(lines.includes('@internal path /readyz /metrics /platform /platform/*'));
  assert.equal(lines.filter((l) => l === 'respond @internal 404').length, 2);
});

test('files outside the application get their headers from the sites block alone', () => {
  const lines = directives(production);
  for (const line of [
    '?X-Content-Type-Options nosniff',
    '?Cross-Origin-Resource-Policy same-origin',
    '?Strict-Transport-Security max-age=31536000',
    '@fonts path /fonts/*',
    'header @fonts ?Cache-Control "public, max-age=31536000, immutable"',
    '@scripts path /_admin/* /_form/* /_image/* /_site/*',
    'header @scripts ?Cache-Control no-cache',
  ])
    assert.equal(lines.filter((l) => l === line).length, 1, line);
});

test('a routing change in only one file is caught', () => {
  const opened = ci.replace(
    '@internal path /internal/* /readyz /metrics',
    '@internal path /readyz'
  );
  assert.deepEqual(routingDiff(production, opened), [
    'line 29: @internal path /internal/* /readyz /metrics | @internal path /readyz',
  ]);
  assert.notDeepEqual(
    routingDiff(production, ci.replace('reverse_proxy {$WEB_ADDRESS}', 'reverse_proxy api:3000')),
    []
  );
});
