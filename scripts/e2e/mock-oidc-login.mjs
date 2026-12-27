// The admin measurement signs in through this run's mock IdP, which has a certificate of its own.
// Only the browser that signs in trusts it, by exact key and next to the measured origin's; the
// Lighthouse browser and every public scope keep trusting the measured origin alone.
// Rejected: ignoring certificate errors in that browser. A login answered by another process on
// the same port would then count as this run's.
import { createHash, X509Certificate } from 'node:crypto';

/** Chromium's pin for one certificate: base64 of the SHA-256 of its public key. */
export const spkiPin = (pem) =>
  createHash('sha256')
    .update(new X509Certificate(pem).publicKey.export({ type: 'spki', format: 'der' }))
    .digest('base64');

export const needsLogin = (scope) => scope === 'full' || scope === 'admin';

/**
 * The launch argument of the browser that prepares a run. For a scope with a login, `mockPin` must
 * be the one pin of the certificate that scripts/e2e/e2e.mjs made for this run (`mockCert`).
 */
export function preparationTrust({ scope, originPin, mockPin, mockCert }) {
  const pins = [originPin];
  if (needsLogin(scope)) {
    // The comparison also refuses a list, a wildcard and a pin inherited from another run.
    if (!mockPin || !mockCert || mockPin !== spkiPin(mockCert))
      throw new Error('MOCK_OIDC_SPKI is not the pin of the mock IdP certificate of this run');
    pins.push(mockPin);
  }
  return `--ignore-certificate-errors-spki-list=${pins.join(',')}`;
}

/**
 * Signs in and returns the session cookie. The summary with a failure in it is uploaded, and
 * Playwright's own errors quote the address, with the state and nonce of the login in its query:
 * each step therefore fails with a sentence of its own.
 */
export async function signIn(page, origin, timeout = 30_000) {
  const step = async (failure, action) => {
    try {
      return await action();
    } catch {
      throw new Error(`Mock login: ${failure}`);
    }
  };
  const list = `${origin}/admin/probe/content`;
  await step('the admin did not offer a sign-in', async () => {
    await page.goto(list, { timeout });
    await page.locator('main a[href*="start=1"]').click({ timeout });
  });
  await step('the page of the mock IdP did not open', () =>
    page.getByRole('heading', { name: 'Mock IdP' }).waitFor({ timeout })
  );
  await step('the admin did not open after signing in', async () => {
    await page.getByLabel('E-mail').fill('e2e-admin@probe.test', { timeout });
    await page.getByRole('button', { name: 'Sign in' }).click({ timeout });
    await page.waitForURL(list, { timeout });
  });
  // Asked for the admin's address: the session does not exist outside `/admin`.
  const cookie = (await page.context().cookies(list)).find((c) => c.name === 'mycel_session');
  if (!cookie) throw new Error('Mock login: no session was issued');
  return cookie;
}
