# Contributing

Thanks for looking. This project is early; the most useful contributions right now are review of the [decisions](docs/adr/) and bug reports against them. Dreamkit CMS (codename Mycel) is built for the clients of [Dreamkit](https://dreamkit.eu): a feature is added when one of them needs it and there is no public roadmap, so open an issue before you build one.

## Before you write code

1. Read `docs/adr/` (twenty short files). A change that contradicts an accepted ADR needs a new ADR first.
2. Read [`docs/architecture/overview.md`](docs/architecture/overview.md) for where things go and which packages may import which.

## From a fresh checkout to a working signup in five commands

Needs Node 22 and Docker (for Postgres only; the apps run on the host).

```sh
npm install
cp .env.example .env
npm run db:up       # Postgres 16 from compose.dev.yml, waits until it is healthy
npm run db:seed     # applies migrations, then creates tenant `probe` with a signup page, plus a filled demo page and article
npm run dev         # API + outbox worker on :8787, web on :5173
```

Open <http://localhost:5173/probe/signup>, sign up, and the confirmation mail is printed in the `[api]` output; follow the link in it and the supporter's list moves from pending to confirmed (`POST /v1/supporter.get` shows both). `db:seed` is idempotent; run it again whenever you like. The same site is served from its hostname at <http://probe.localhost:5173/signup> (every tenant gets `<slug>.<PLATFORM_DOMAIN>`, and browsers resolve `*.localhost` to loopback); the `/probe/...` path form is development only. See [`docs/reference/hostnames.md`](docs/reference/hostnames.md) for custom domains.

**Logging in as an operator.** Without `OIDC_ISSUER` in `.env`, `npm run dev` also starts a mock IdP (`scripts/e2e/mock-oidc.mjs`, `[idp]` in the output). Open <http://localhost:5173/admin>: you land on its "sign in as" form with `admin@probe.test` filled in, the admin `db:seed` invited, and come back to the admin of tenant `probe`. Untick "Address verified" to see that an unverified address never claims an invitation. There you invite members and make API keys: the token is shown once, on the page after "create", and works as `Authorization: Bearer <token>` against the API on :8787 with the capabilities you ticked (never `tenant:admin`). The seed also stores `MYCEL_API_KEY` from `.env` as key `seed`, which the MCP server (`npm run mcp -w @mycel/mcp`) acts with; revoke it in the admin and the running MCP server stops on its next call.

This sequence was last run on 2026-10-21 on Linux with Docker Engine 29 and Compose v5: `db:up` on a machine whose 5432 was taken needed `MYCEL_PG_PORT=5435` in `.env` (and that port in both URLs), after which `db:seed` and a signup through the built web app, worker and confirmation link worked (the same path `npm run verify` drives end to end). On macOS, Docker Desktop was not usable that day; the Homebrew route below worked instead.

Without Docker, any Postgres 16 works: point `DATABASE_URL` in `.env` at a role that owns the database and may create roles (`CREATEROLE`), then skip `db:up`. On macOS that is `brew install postgresql@16`, `brew services start postgresql@16`, `createdb mycel`, and `DATABASE_URL=postgres://<your user>@localhost:5432/mycel` (Homebrew's superuser is your own account, no password). `db:up` publishes Postgres on `127.0.0.1:5432`; if that port is taken, set `MYCEL_PG_PORT` in `.env` and use the same port in `DATABASE_URL`, `APP_DATABASE_URL` and `AUTH_DATABASE_URL`.

Other scripts:

| Script               | What it does                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `npm run db:migrate` | applies new migrations only (forward-only SQL in `packages/db/migrations`)                     |
| `npm run worker`     | runs the outbox worker and janitor on their own (`MYCEL_WORKER=off` keeps them out of the API) |
| `npm run verify`     | the gate, see below                                                                            |

## The gate

```sh
npm run verify
```

`verify` is the gate: `verify:checks` (formatting, dependency rules, infrastructure gates, types, a collection run with an empty environment, tests, build), then `test:e2e` (the Playwright + axe end-to-end tests). Keep it green on every commit. CI runs the same parts split over jobs: `checks` runs `verify:checks` without the tests, `unit` runs the tests against its own database, `browsers` runs `test:e2e` per project (`a11y`, `no-js`), and `security`, `image` and `compose` run beside them; job `verify` requires all six (`.github/workflows/verify.yml`).

`test`, `test:e2e` and `quality` read `.env` themselves, and a variable already set in your shell wins. With the steps above, `verify` runs the database suites, including the Row Level Security conformance test (`packages/db/src/rls.conformance.test.ts`), and the end-to-end tests (after `npx playwright install chromium`). The end-to-end run starts the API with its worker on port 8797 (`E2E_API_PORT` to change it; the other ports and the guards are in [testing.md](docs/architecture/testing.md#local-database)) and a console mailer that spools to a temporary directory, so the signup spec can follow the confirmation link. It also uses OpenSSL to create a throwaway TLS certificate for the mock OpenID provider.

Without a database the two differ on purpose. `npm run test` skips the database suites and says so, so a unit test works on a bare checkout; in CI (`E2E_REQUIRED=1`) a missing database fails it. `npm run test:e2e`, and so `verify`, always fails and names what is missing: a green `verify` means the browser tests ran.

## Container image

One image runs every process; the command picks which one:

```sh
docker build -t mycel .
docker run --env-file <your env file> -p 3000:3000 mycel web   # or: api | worker | migrate | mycel | mcp
```

The variables are the ones in `.env.example`. The image sets `NODE_ENV=production`, in which `MAILER=console` is refused, and `localhost` in a database URL means the container itself, not your machine.

Each process answers `GET /healthz` on `$PORT` (3000 in the image), which the image's `HEALTHCHECK` probes. CI builds the image on every pull request and checks that `api`, `web` and `worker` become healthy; it does not push it anywhere (a release tag does, see [`docs/upgrading.md`](docs/upgrading.md#releases)). The job `compose` then runs the whole production stack from it (`scripts/compose-proof.sh`; run it yourself after `docker build -t mycel:ci .`). Running it on a server: [`docs/self-hosting.md`](docs/self-hosting.md).

## Pull requests

The title of a pull request is a [conventional commit](https://www.conventionalcommits.org/): `type(scope): subject`, with `type` one of `feat`, `fix`, `perf`, `refactor`, `docs`, `test`, `chore` or `ci`, for example `feat(content): article teaser per locale`. Pull requests are squash-merged and the squash title becomes the line in [`CHANGELOG.md`](CHANGELOG.md), so write it for someone who runs Dreamkit CMS. A change that breaks something for them puts `!` after the type (`feat(api)!: …`) and explains in the description what to do; a migration that drops or renames a column says which release stopped writing it ([`docs/upgrading.md`](docs/upgrading.md), promise 3). Never edit a migration that is on `main`: CI refuses it, add a new one. The template asks for the evidence the review reads first ([`docs/architecture/review.md`](docs/architecture/review.md)); fill it in rather than deleting it.

## Developer Certificate of Origin

We use the [DCO](https://developercertificate.org/) instead of a CLA. Sign off every commit:

```sh
git commit -s -m "..."
```

That adds `Signed-off-by: Name <email>` and certifies you have the right to contribute the change under the AGPL-3.0. Code written with an AI assistant is fine; you are the author and you sign.

## Conventions

- TypeScript strict, ESM, Prettier (2 spaces, single quotes, 100 columns).
- Config files and non-trivial modules open with a comment that says _why_, including the rejected alternative.
- Copy lives in i18n catalogs, never in components or services (ADR 007).
- Every use case gets a registry entry, a schema and a test; HTTP, MCP and UI follow from the registry (ADR 009).
- Public rendering must work without JavaScript; axe must pass (ADR 009).

## Reporting security issues

See [`SECURITY.md`](SECURITY.md).
