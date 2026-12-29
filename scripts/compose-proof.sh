#!/bin/sh
# The compose proof (TODO #18a): compose.yml on an empty system, checked from outside through
# Caddy and from inside the network. CI job `compose` runs it after building mycel:ci; locally:
#
#   docker build -t mycel:ci . && scripts/compose-proof.sh
#
# It starts the stack with compose.ci.yml and compose.ci.env, runs `mycel blob init` and
# `mycel setup`, asserts, and stops at the first failure with the logs. `KEEP=1` leaves the stack
# running afterwards; otherwise it is removed with its volumes, so every run starts empty.
# Rejected: the assertions inline in verify.yml, which a developer cannot run before pushing.
set -eu

export COMPOSE_PROJECT_NAME="${COMPOSE_PROJECT_NAME:-mycel-proof}"
dc() {
  docker compose --env-file compose.ci.env -f compose.yml -f compose.ci.yml --profile local-s3 "$@"
}
HTTPS_PORT=18443
failures=0

cleanup() {
  status=$?
  if [ "$status" -ne 0 ] || [ "$failures" -ne 0 ]; then dc logs --no-color --tail 200 || true; fi
  [ "${KEEP:-0}" = 1 ] || dc down --volumes --remove-orphans >/dev/null 2>&1 || true
}
trap cleanup EXIT

ok() { echo "ok   $1"; }
fail() {
  echo "FAIL $1" >&2
  failures=$((failures + 1))
}
# expect <description> <expected> <actual>
expect() { if [ "$2" = "$3" ]; then ok "$1"; else fail "$1: expected '$2', got '$3'"; fi; }

# The HTTP status of https://<host><path> through Caddy, resolved to this machine.
# 000 when there is no HTTP answer at all (a refused TLS handshake).
outside() {
  curl -sk -o /dev/null -w '%{http_code}' --max-time 10 \
    --resolve "$1:$HTTPS_PORT:127.0.0.1" "https://$1:$HTTPS_PORT$2" || true
}

dc down --volumes --remove-orphans >/dev/null 2>&1 || true
dc up -d --wait --wait-timeout 180

dc run --rm -T worker mycel blob init
dc run --rm -T worker mycel setup --tenant demo --name Demo --locales nl,en \
  --operator admin@example.test --hostname www.demo-site.test | tee /dev/stderr |
  grep -q '^admin: https://admin.example.test/admin/demo$' && ok 'mycel setup' || fail 'mycel setup'
dc run --rm -T worker mycel setup --tenant demo --name Demo --locales nl,en \
  --operator admin@example.test --hostname www.demo-site.test |
  grep -q '^nothing changed$' && ok 'mycel setup is idempotent' || fail 'mycel setup rerun'

# Every name that must have a certificate answers first, within 90 seconds together. On a fresh
# start Caddy clears empty certificate folders and can take the one its first certificate is about
# to be written to; it tries again after 60 seconds, and the checks below would call that a broken
# release. A name that stays silent ends the proof here. The two names that must not get a
# certificate do not wait: silence is their right answer. Rejected: a retry inside `outside`, which
# would hide a site that answers only now and then.
certificate_deadline=$(($(date +%s) + 90))
for host in demo.example.test admin.example.test api.example.test; do
  while [ "$(outside "$host" /healthz)" = 000 ]; do
    if [ "$(date +%s)" -ge "$certificate_deadline" ]; then
      fail "certificate for $host: no answer within 90 seconds"
      exit 1
    fi
    sleep 2
  done
  ok "certificate for $host"
done

# From outside, through Caddy (on-demand certificate after Caddy asked the application).
expect 'site /healthz via Caddy' 200 "$(outside demo.example.test /healthz)"
expect 'admin origin /healthz via Caddy' 200 "$(outside admin.example.test /healthz)"
expect '/internal/* closed' 404 \
  "$(outside demo.example.test '/internal/hostnames/allowed?domain=demo.example.test')"
expect '/readyz closed on sites' 404 "$(outside demo.example.test /readyz)"
expect '/metrics closed on sites' 404 "$(outside demo.example.test /metrics)"
expect 'API /healthz via Caddy' 200 "$(outside api.example.test /healthz)"
for path in /readyz /metrics /platform/tenants; do
  expect "API $path closed" 404 "$(outside api.example.test "$path")"
done
# An unknown name gets no certificate: the ask says no, so the TLS handshake fails.
expect 'no certificate for an unknown hostname' 000 "$(outside nope.example.test /healthz)"
# An unverified custom hostname gets none either (verification is DNS, which CI does not have).
expect 'no certificate for an unverified custom hostname' 000 \
  "$(outside www.demo-site.test /healthz)"

# What Caddy itself adds to a tenant page (scripts/quality/spec-checklist.json names these lines
# for compression, http3, http1-workarounds, https-tls and tls-configuration): compressed HTML,
# HTTP/2, HTTP/3 advertised, and no handshake below TLS 1.2. A missing path renders the full
# tenant 404 page, which is long enough for `encode` to compress, so no content is needed.
# HTTP/3 itself is not dialled: compose.ci.yml publishes TCP only. The TLS 1.1 request lowers
# OpenSSL's security level: at the default level the client offers no protocol below TLS 1.2 and
# fails before any ClientHello, so the check would pass whatever Caddy accepts.
page() {
  curl -sk -o /dev/null --max-time 10 --resolve "demo.example.test:$HTTPS_PORT:127.0.0.1" \
    "$@" "https://demo.example.test:$HTTPS_PORT/compose-proof-page" || true
}
expect 'page compressed with zstd' zstd \
  "$(page -H 'Accept-Encoding: zstd' -w '%header{content-encoding}')"
expect 'page compressed with gzip' gzip \
  "$(page -H 'Accept-Encoding: gzip' -w '%header{content-encoding}')"
expect 'page over HTTP/2' 2 "$(page --http2 -w '%{http_version}')"
case "$(page -w '%header{alt-svc}')" in
  *h3=*) ok 'HTTP/3 advertised in Alt-Svc' ;;
  *) fail 'HTTP/3 advertised in Alt-Svc: no h3 in Alt-Svc' ;;
esac
expect 'TLS 1.1 refused' 000 \
  "$(page --tlsv1.0 --tls-max 1.1 --ciphers 'DEFAULT@SECLEVEL=0' -w '%{http_code}')"
expect 'TLS 1.3 accepted' 404 "$(page --tlsv1.3 -w '%{http_code}')"

# The address the Speculation-Rules header names on a hostname site, through Caddy. A development
# site reaches it under its slug, which is the form the browser tests see. The header itself is
# not checked here: the only page in this proof is the 404 above, and a 404 carries none.
expect 'speculation rules file on a hostname' '200 application/speculationrules+json' \
  "$(curl -sk -o /dev/null --max-time 10 --resolve "demo.example.test:$HTTPS_PORT:127.0.0.1" \
    -w '%{http_code} %{content_type}' "https://demo.example.test:$HTTPS_PORT/_site/speculation.json" || true)"

# The discovery documents on each kind of host, through Caddy (a browser test covers the rest of the
# table in docs/reference/hostnames.md). The last value says which address the catalog is about.
resource() {
  curl -sk -o /dev/null --max-time 10 --resolve "$1:$HTTPS_PORT:127.0.0.1" \
    -w '%{http_code} %{content_type}' "https://$1:$HTTPS_PORT$2" || true
}
catalog_anchor() {
  curl -sk --max-time 10 --resolve "$1:$HTTPS_PORT:127.0.0.1" \
    "https://$1:$HTTPS_PORT/.well-known/api-catalog" |
    sed -n 's/.*"anchor":"\([^"]*\)".*/\1/p' || true
}
for host in demo.example.test admin.example.test api.example.test; do
  expect "security.txt on $host" '200 text/plain; charset=utf-8' \
    "$(resource "$host" /.well-known/security.txt)"
  expect "api-catalog on $host is a linkset" 200 \
    "$(outside "$host" /.well-known/api-catalog)"
done
expect 'catalog of a site anchors its read route' 'https://api.example.test/v1/sites/demo' \
  "$(catalog_anchor demo.example.test)"
expect 'catalog of the platform origin anchors the API' 'https://api.example.test/v1' \
  "$(catalog_anchor admin.example.test)"
expect 'catalog of the API host anchors the API' 'https://api.example.test/v1' \
  "$(catalog_anchor api.example.test)"

# Files outside the application (adapter-node serves them before its handler), so only Caddy can
# give them these (scripts/quality/spec-checklist.json names this block for font-loading and
# cross-origin-isolation). A script keeps its name across releases: it must revalidate, with a 304.
file_header() {
  curl -sk -o /dev/null --max-time 10 --resolve "demo.example.test:$HTTPS_PORT:127.0.0.1" \
    -w "%header{$2}" "https://demo.example.test:$HTTPS_PORT$1" || true
}
FONT=/fonts/inter/inter-latin-roman.woff2
SCRIPT=/_form/proof.js
expect 'font cached for a year' 'public, max-age=31536000, immutable' \
  "$(file_header "$FONT" cache-control)"
expect 'script revalidates' no-cache "$(file_header "$SCRIPT" cache-control)"
for file in "$FONT" "$SCRIPT" /_admin/nav.js /_image/lightbox.js; do
  expect "nosniff on $file" nosniff "$(file_header "$file" x-content-type-options)"
  expect "resource policy on $file" same-origin \
    "$(file_header "$file" cross-origin-resource-policy)"
  expect "HSTS on $file" max-age=31536000 "$(file_header "$file" strict-transport-security)"
done
expect 'script answers a 304 on its ETag' 304 \
  "$(curl -sk -o /dev/null --max-time 10 --resolve "demo.example.test:$HTTPS_PORT:127.0.0.1" \
    -H "If-None-Match: $(file_header "$SCRIPT" etag)" -w '%{http_code}' \
    "https://demo.example.test:$HTTPS_PORT$SCRIPT" || true)"

# From inside the network: the ask route answers Caddy.
inside() {
  dc exec -T caddy wget -q -O /dev/null "http://web:3001/internal/hostnames/allowed?domain=$1" &&
    echo 200 || echo 404
}
expect 'ask allows the platform hostname' 200 "$(inside demo.example.test)"
expect 'ask allows the platform origin' 200 "$(inside admin.example.test)"
expect 'ask refuses an unknown hostname' 404 "$(inside nope.example.test)"

# The port of `web` is closed on the other two, so a connection that ends up at the wrong container
# after an update is refused instead of answered with a 404 (compose.yml).
for svc in api worker; do
  expect "$svc refuses the port of web" refused "$(dc exec -T caddy sh -c \
    "wget -q -T 5 -O /dev/null http://$svc:3001/healthz 2>&1 | grep -o refused || echo answered")"
done

# Credentials per service (ADR 011 rule 1).
for svc in api web; do
  if dc exec -T "$svc" printenv DATABASE_URL >/dev/null 2>&1; then
    fail "$svc has DATABASE_URL"
  else ok "$svc has no DATABASE_URL"; fi
done
psql() { dc exec -T postgres psql -U mycel -d mycel -Atc "$1"; }
expect 'schema owner is no superuser' f "$(psql "select rolsuper from pg_roles where rolname = 'mycel'")"
expect 'every migration applied' "$(ls packages/db/migrations/*.sql | wc -l | tr -d ' ')" \
  "$(psql 'select count(*) from schema_migrations')"
expect 'worker /readyz' ok "$(dc exec -T worker node -e \
  "fetch('http://127.0.0.1:3002/readyz').then(async (r) => console.log(r.ok ? 'ok' : r.status + ' ' + (await r.text())))")"

# Self-service export (TODO #28): asked for as a site administrator would, built by the running
# worker with the image's own `tar`, and written to the bucket outside the media prefix.
expect 'tar in the runtime image' yes "$(dc exec -T worker sh -c 'tar --version >/dev/null && echo yes || echo no')"
expect 'export built by the worker' ready "$(dc exec -T worker node --input-type=module -e "
import { createRuntime } from '@mycel/api/compose';
import { exportArchiveKey, systemPrincipal, useCases } from '@mycel/core';
const rt = createRuntime(undefined, { service: 'proof' });
try {
  const demo = await rt.tenants.findBySlug('demo');
  const admin = systemPrincipal(demo.id, 'compose-proof');
  const { id } = await rt.invoker.run(useCases.requestExport, admin, {});
  let status = 'queued';
  for (let i = 0; i < 60 && (status === 'queued' || status === 'running'); i++) {
    await new Promise((r) => setTimeout(r, 2000));
    status = (await rt.invoker.run(useCases.listExports, admin, {})).exports.find((e) => e.id === id).status;
  }
  const head = await rt.blobs.head(exportArchiveKey(demo.id, id));
  console.log(status === 'ready' && head && head.size > 0 ? 'ready' : status);
} finally {
  await rt.close();
}" | tail -n 1)"

# A new site filled from the image alone (docs/reference/starter.md): the command reads what was
# asked from standard input, the running worker places the pack with the photos the image carries
# and scales them into the bucket, and a visitor gets the petition. The browser suite walks the
# pages; a photo missing from the image, or a worker that cannot place them, only shows here.
dc run --rm -T worker mycel tenants create start 'Wilgenpark' nl >/dev/null
expect 'a new site filled by the worker' 'start filled with its examples' \
  "$(printf '{ "topic": "nature_climate" }' |
    dc run --rm -T worker mycel tenants starter start --file /dev/stdin | tail -n 1 | tr '\t' ' ')"
expect 'the petition of a new site' 200 "$(outside start.example.test /petitie)"

if [ "$failures" -ne 0 ]; then
  echo "$failures check(s) failed" >&2
  exit 1
fi
echo 'compose proof: all checks passed'
