// End-to-end gate for public pages (ADR 009 rule 3): Playwright drives the production build with
// JavaScript disabled, and axe must report zero violations (WCAG 2.2 AA rule set). Run via `npm run test:e2e` at the
// root, which migrates and seeds first and skips cleanly when no database is configured.
// Rejected: running against `vite dev`, which serves different markup and assets than production.

import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';

// One font for every run on Linux: the admin sets `system-ui`, which the CI runner
// resolves to DejaVu Sans and a dev machine to whatever it has installed (Noto Sans on one dev server,
// narrower), so a label or an ⓘ that fits locally overflowed in CI three times. Chromium on Linux
// asks fontconfig, so pointing it at e2e/fonts/ (Latin subsets of DejaVu Sans and Sans Mono, the
// CI fonts) makes every machine measure what CI measures. Set here, so the runner, its workers
// and every browser they launch inherit it, also contexts a spec opens itself. macOS Chromium
// does not use fontconfig and keeps the system font: CI stays the reference there.
// Rejected: rewriting each stylesheet to a webfont through `context.route` (a context a spec
// opens itself, or a persistent one, misses it, and the no-js project cannot wait for the load),
// and the full system DejaVu (not on every machine, and not the same version).
if (process.platform === 'linux')
  process.env['FONTCONFIG_FILE'] = fileURLToPath(new URL('e2e/fonts/fonts.conf', import.meta.url));

const port = 4173;
const origin = `http://127.0.0.1:${port}`;
// The web front never holds the schema owner's connection (ADR 011 rule 1, TODO #20b); the spec
// process keeps it for its fixtures, the server under test does not get it.
const { DATABASE_URL: _owner, ...frontEnv } = process.env;

const mockOidcSpki = process.env['MOCK_OIDC_SPKI'];
export default defineConfig({
  testDir: 'e2e',
  // A `.test.ts` beside the helpers is a Vitest suite over a pure helper; only specs drive a browser.
  testMatch: '**/*.spec.ts',
  // Measures every mail the run sent, once the specs are done.
  globalTeardown: './e2e/lib/mail/fits-a-phone.ts',
  fullyParallel: false,
  reporter: process.env['CI'] ? 'github' : 'list',
  use: {
    baseURL: origin,
    screenshot: 'only-on-failure',
    launchOptions: mockOidcSpki
      ? { args: [`--ignore-certificate-errors-spki-list=${mockOidcSpki}`] }
      : {},
  },
  // Assertions wait up to 15 s instead of Playwright's 5. In a full `verify` the e2e run shares
  // the machine with the build and the database suites, and the first hop through the mock IdP
  // (OIDC discovery, a redirect, a cold page) went past 5 s: the `Mock IdP` heading in
  // media.spec.ts (PR #27, #32) and the hostnames UI gate's login (PR #33), each green alone
  // (TODO #27). A passing assertion returns as soon as it holds, so only a real failure waits
  // longer. Rejected: a longer wait in the shared `login` only (the next slow step is not a
  // login), and fewer workers (slows every run for a load spike).
  expect: { timeout: 15_000 },
  // The same flows run twice. `no-js` proves the product promise (everything works with
  // JavaScript disabled); `a11y` runs axe, which has to inject a script to analyse the page.
  // The pages ship no script but a form's proof-of-work module (asserted) and, on a site that
  // opted into measurement, the pageview script, so both projects see identical documents; only
  // `a11y` runs those.
  projects: [
    { name: 'no-js', use: { javaScriptEnabled: false } },
    { name: 'a11y', use: { javaScriptEnabled: true } },
  ],
  webServer: {
    command: 'node build/index.js',
    url: `${origin}/probe/signup`,
    reuseExistingServer: false,
    env: {
      ...(frontEnv as Record<string, string>),
      // Browser fixtures seed the cache; the worker never sees this provider allowlist.
      SOCIAL_CONVERSATION_MASTODON_ORIGINS: 'https://social.example.org',
      HOST: '127.0.0.1',
      PORT: String(port),
      PUBLIC_BASE_URL: origin,
      // Behind Caddy the client address comes from this header; tests use it to get a fresh
      // rate-limit bucket per run instead of tripping the per-IP limit on reruns.
      ADDRESS_HEADER: 'x-forwarded-for',
      // adapter-node 6 derives the origin (for the CSRF check on form posts) from this header and
      // defaults to https; behind Caddy it is set by the proxy, here by the tests.
      PROTOCOL_HEADER: 'x-forwarded-proto',
      // As docker/entrypoint.sh sets it: the media upload takes up to 25 MB (TODO #10b).
      BODY_SIZE_LIMIT: '26M',
      // Seconds a silent connection stays open: longer than any test, so the server never closes
      // one that a test's request client is about to use again. At Node's 5 s (plus 1 s) a test
      // that was quiet for six seconds got ECONNRESET, twice in CI; reproduced 43 of 300 times.
      // Rejected: request retries, which would also hide a server that really died.
      KEEP_ALIVE_TIMEOUT: '600',
    },
  },
});
