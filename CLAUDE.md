# Mycel - agent context

Codename of Dreamkit CMS, the open-core successor to Dreamkit's WordPress platform: campaign sites, forms, donations, supporters and mailing in one EU-hosted application. AGPL-3.0, TypeScript monorepo. This file is also `AGENTS.md`.

**Read first, every session**: `docs/adr/` (the contract you build against), `docs/architecture/overview.md` (package map and import rules), `docs/architecture/testing.md` (which conformance suite your change must grow) and, when reviewing, `docs/architecture/review.md` (the six-field record, one extra counterproof at most, `scripts/review-signals.mjs`). A brief or TODO item that contradicts an accepted ADR is wrong until the ADR is superseded: stop and flag it.

## Commands

```sh
npm install
npm run verify      # verify:checks, then test:e2e; run before every PR
npm run verify:checks # format:check, lint:deps, lint:infra, typecheck, test:collect, test, build
npm run format      # fix formatting
npm run test        # vitest; reads .env, database suites skip without DATABASE_URL
npm run test:e2e    # Playwright + axe on a build; reads .env, fails without a database
npm run dev         # builds the packages, then API with worker, web and, without OIDC_ISSUER, a mock IdP
```

CI does not run `verify` as one command (`.github/workflows/verify.yml`). Job `checks` runs `verify:checks` without the tests, plus the DCO and unchanged-migrations checks, `unit` runs `npm run test` against its own database, `browsers` runs `test:e2e` per project (`a11y`, `no-js`) in six shards each, and `security`, `image` and `compose` run beside them; job `verify` requires all six. A merge queue run and a push to `main` may reuse an earlier passed run on the same files; what runs when, and why: `docs/reference/ci.md`. Commits are signed off: `git commit -s`.

## Frozen design decisions

The ADRs are authoritative; a one-line summary of each frozen decision is in [`docs/adr/README.md` § Summary of the frozen decisions](docs/adr/README.md#summary-of-the-frozen-decisions). Read it before changing anything an ADR covers. Five hold in nearly every change:

- **`packages/core` is framework-free** and imports no I/O library; adapters implement its ports; fronts call its use-case registry. `scripts/gates/check-dependency-rules.mjs` enforces direction and licences (ADR 001, 006, 008).
- **One Postgres, `tenant_id` on every tenant-owned row, forced RLS**, tenant context from authentication via `set_config` per transaction, never from a payload (ADR 002).
- **Every localisable string or field is localisable from the start**; copy in i18n catalogs only (ADR 007).
- **HTML first, JavaScript as enhancement, axe gate in CI; every use case is an MCP tool with the same authorization** (ADR 009).
- **Background work crosses tenants only through a dedicated role and the outbox** (ADR 011).

## Layout

```
packages/core/src/<module>/   model.ts · service.ts · ports.ts · events.ts · *.test.ts
packages/core/src/use-cases.ts every use case and buildRegistry(), which fronts call
packages/db/migrations/       plain forward-only SQL; RLS policy next to each table
packages/api/src/             Hono app, auth middleware, route + OpenAPI generation
packages/mcp/src/             MCP server over the registry
apps/web/src/routes/          (public) tenant sites · (admin) operator UI
docs/adr/                     decisions · docs/plans → ../mycel-planning (private, gitignored)
```

Imports between workspaces go through package names (`@mycel/core`), never relative paths across packages.

## Frontend quality

For frontend plans, changes and quality regressions, load `.agents/skills/mycel-frontend-quality/SKILL.md`. The measurable contract is `docs/architecture/frontend-quality.md`: public Lighthouse 100 in all four categories, accessibility and task-level gates, representative fixtures and repair work that strengthens the shared construction rules. Check its implementation-status paragraph; a specified gate is not an active check.

## Conventions

- TypeScript strict + `noUncheckedIndexedAccess`; ESM; Prettier 2 spaces, single quotes, 100 columns.
- Config files and non-trivial modules open with a _why_ comment including the rejected alternative.
- Public UI: native elements first, no ARIA where semantics suffice, works without JavaScript. Admin may be interactive but passes the same axe gate.
- What a person reads says Dreamkit CMS, or no name; what a machine reads stays `mycel` (ADR 006 rule 5). `apps/web/src/i18n/catalog.test.ts` guards the catalogs.
- English in code, docs and ADRs (public repo). Dutch in the private planning sibling. No em dashes in prose.
- Never commit secrets, client data or prices: this repo is public. Those live in private siblings.

## How work is organised

This repository follows the owner's general way of working (skill `werkwijze` in `~/.claude`):

- **Now**: `docs/plans/TODO.md`: claim board and open work, budget 100 items and 100 KB.
- **Briefs**: `docs/plans/briefs/<slug>.md`; once carried out, `docs/plans/done/`.
- **Handoff per lane**: `/handoff` reads `docs/plans/handoff/<lane>.md` (`mbp` or `dev`) plus the shared `handoff/queue.md`; a session that finishes work overwrites only its own lane's file and ends with the closing line. `docs/plans/HANDOFF.md` is a stub.
- **Lanes**: `dev` builds platform and operations, `mbp` content and publishing; which code and which TODO items belong to which lane, and how shared registration points and migration numbers work: `docs/plans/lanes.md`. Build only items of your own lane.
- **Roles**: the steering model briefs, decides and reviews; the executing model carries out one brief per session on a branch and never merges its own PR. Which model has which role follows from `werkwijze` § Modelkeuze per sessie and `~/.claude/models.conf`.
- **Rhythms**: `merge-housekeeping` per delegated merge; `reorg-audit` at the drift threshold; `tighten-scan` on request.

Deviations from that way of working:

1. **`docs/plans/` is a symlink to the private sibling `../mycel-planning`**, because this repository is public. Planning commits go in that sibling; on a fresh checkout: `ln -s ../../mycel-planning docs/plans`.
2. **All commits are signed off** (`git commit -s`, DCO, ADR 006); CI refuses a PR without.
3. **Review-and-merge follows `docs/architecture/review.md`** and, during the pilot (until 2026-11-06 or twelve reviews), registers each review in `docs/plans/reference/review-pilot-2026-10.md`: signals block, chosen lens, existing evidence, minutes. At most one extra counterproof per PR; never a fix or a merge out of the review itself.
4. **Features before edge cases** (owner decision, 2026-11-16): a review finding off the main path is a parked note, not an item, a brief or a question for the owner; a delivered item gets at most one follow-up from its own review. The triage is `docs/architecture/review.md` § Item or note.

## Relation to Dreamkit

`../dreamkit` (WordPress platform) and `../dreamkit-supporter-registry` (Hono service) are the predecessors. Read them for behaviour to preserve and for the event contract; never import from them. Client work stays in the Dreamkit client repos until a tenant migrates; migration is a brief, not a side effect.
