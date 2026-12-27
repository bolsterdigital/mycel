// The login that opens the admin measurement, against the real mock IdP and in a real browser: a
// weekly run once lost all sixty admin results because its browser trusted Caddy's key only.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import { createServer as createPortProbe } from 'node:net';
import { test } from 'node:test';
import { mockOidcTls } from './mock-oidc-tls.mjs';
import { preparationTrust, signIn, spkiPin } from './mock-oidc-login.mjs';

const site = mockOidcTls();
const idp = mockOidcTls();
const pem = (tls) => readFileSync(tls.MOCK_OIDC_TLS_CERT, 'utf8');
const trust = (over = {}) =>
  preparationTrust({
    scope: 'admin',
    originPin: site.MOCK_OIDC_SPKI,
    mockPin: idp.MOCK_OIDC_SPKI,
    mockCert: pem(idp),
    ...over,
  });
const FLAG = '--ignore-certificate-errors-spki-list=';

test('only a scope with a login trusts the mock IdP, by the pin of its own certificate', () => {
  const [caddy, mock] = [site.MOCK_OIDC_SPKI, idp.MOCK_OIDC_SPKI];
  assert.equal(spkiPin(pem(idp)), mock);
  for (const scope of ['admin', 'full']) assert.equal(trust({ scope }), `${FLAG}${caddy},${mock}`);
  for (const scope of ['default', 'demo'])
    for (const mockPin of [mock, undefined])
      assert.equal(trust({ scope, mockPin, mockCert: undefined }), `${FLAG}${caddy}`);
  for (const mockPin of [undefined, '', '*', caddy, `${mock},${caddy}`, ` ${mock}`])
    assert.throws(() => trust({ mockPin }), /not the pin of the mock IdP/, String(mockPin));
  assert.throws(() => trust({ mockCert: undefined }), /not the pin of the mock IdP/);
});

test('the measurement signs in with both pins; a missing or wrong one stops at the IdP', async (t) => {
  const { chromium } = await import('@playwright/test');
  if (!existsSync(chromium.executablePath())) {
    if (process.env.CI) throw new Error('Chromium required for the measurement login');
    return t.skip('Playwright Chromium is not installed');
  }
  const port = await new Promise((resolve) => {
    const probe = createPortProbe().listen(0, '127.0.0.1', () => {
      const { port: free } = probe.address();
      probe.close(() => resolve(free));
    });
  });
  const provider = spawn('node', ['scripts/e2e/mock-oidc.mjs'], {
    cwd: new URL('../..', import.meta.url),
    env: { ...process.env, ...idp, MOCK_OIDC_PORT: String(port) },
    stdio: 'ignore',
  });
  t.after(() => provider.kill('SIGTERM'));
  const issuer = `https://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    if (
      await fetch(`${issuer}/jwks`).then(
        (r) => r.ok,
        () => false
      )
    )
      break;
    assert.ok(i < 80 && provider.exitCode === null, 'the mock IdP started');
    await new Promise((resolve) => setTimeout(resolve, 100));
  }

  // The smallest admin that sends a visitor to the IdP and gives a session on the way back.
  let session = true;
  let origin;
  const app = createServer(
    { key: readFileSync(site.MOCK_OIDC_TLS_KEY), cert: pem(site) },
    (req, res) => {
      const url = new URL(req.url, origin);
      if (url.pathname === '/callback') {
        const cookie = session ? { 'set-cookie': 'mycel_session=s; Path=/admin; HttpOnly' } : {};
        res.writeHead(303, { location: '/admin/probe/content', ...cookie });
        return res.end();
      }
      const query = new URLSearchParams({
        response_type: 'code',
        client_id: 'mycel-e2e',
        redirect_uri: `${origin}/callback`,
        state: 'secret-state',
        nonce: 'secret-nonce',
        code_challenge: 'c',
        code_challenge_method: 'S256',
      });
      if (url.searchParams.has('start')) {
        res.writeHead(303, { location: `${issuer}/authorize?${query}` });
        return res.end();
      }
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<main><a href="?start=1">Sign in</a></main>');
    }
  );
  await new Promise((resolve) => app.listen(0, '127.0.0.1', resolve));
  t.after(() => app.close());
  origin = `https://127.0.0.1:${app.address().port}`;

  const attempt = async (arg, timeout) => {
    const browser = await chromium.launch({ args: ['--no-sandbox', arg] });
    try {
      return await signIn(await browser.newPage(), origin, timeout);
    } finally {
      await browser.close();
    }
  };
  assert.equal((await attempt(trust(), 15_000)).name, 'mycel_session');

  const other = mockOidcTls().MOCK_OIDC_SPKI;
  await Promise.all(
    [`${FLAG}${site.MOCK_OIDC_SPKI}`, `${FLAG}${site.MOCK_OIDC_SPKI},${other}`].map((arg) =>
      assert.rejects(attempt(arg, 4_000), (error) => {
        assert.equal(error.message, 'Mock login: the page of the mock IdP did not open');
        assert.doesNotMatch(String(error.stack), /secret-/);
        return true;
      })
    )
  );
  session = false;
  await assert.rejects(attempt(trust(), 15_000), /no session was issued/);
});
