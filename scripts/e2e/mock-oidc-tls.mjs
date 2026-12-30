// The browser gate uses an HTTPS issuer so avatar claims pass the production URL policy.
// Trust only this run's key in Chromium and only this run's certificate for Node's fixture
// requests. The dev issuer still works over loopback HTTP. Rejected: disabling TLS validation.
import { execFileSync } from 'node:child_process';
import { X509Certificate, createHash, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';

export function mockOidcTls() {
  const dir = mkdtempSync(join(tmpdir(), 'mycel-e2e-oidc-'));
  process.once('exit', () => rmSync(dir, { recursive: true, force: true }));
  const key = join(dir, 'key.pem');
  const cert = join(dir, 'cert.pem');
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-days',
      '1',
      // A name of its own: of two trusted certificates with the same name Node may try the wrong one
      // and refuse this server. Clients check the address, which is the `subjectAltName`.
      '-subj',
      `/CN=mock-idp-${randomUUID()}`,
      '-addext',
      'subjectAltName=IP:127.0.0.1',
      '-keyout',
      key,
      '-out',
      cert,
    ],
    { stdio: 'pipe' }
  );
  const pem = readFileSync(cert, 'utf8');
  setDefaultCACertificates([...getCACertificates('default'), pem]);
  const spki = new X509Certificate(pem).publicKey.export({ type: 'spki', format: 'der' });
  return {
    MOCK_OIDC_TLS_KEY: key,
    MOCK_OIDC_TLS_CERT: cert,
    MOCK_OIDC_SPKI: createHash('sha256').update(spki).digest('base64'),
    NODE_EXTRA_CA_CERTS: cert,
  };
}
