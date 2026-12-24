import { configDefaults, defineConfig } from 'vitest/config';
import { loadDotEnv } from './scripts/lib/repo.mjs';

// One Vitest config at the root: core tests run against in-memory ports (ADR 001), adapter
// tests run only when their infrastructure is present (DATABASE_URL etc.) and skip otherwise.
// apps/web is its own project because its block conformance renders Svelte components, which
// needs the Svelte plugin that lives in that workspace (TODO #8c1). Rejected: importing the
// plugin here from apps/web's node_modules, which ties the root to one workspace's layout.
// The global setup refuses a local database that a newer branch migrated (TODO #27).
// `.env` is read here, before the workers start, so a checkout set up as CONTRIBUTING.md says runs
// its database suites without exporting anything (TODO #175).
loadDotEnv();

// The reporters are Vitest's own choice plus the one that names a test over half of its time limit
// (testing.md rule 12); it needs the line of each test.
export default defineConfig({
  test: {
    globalSetup: ['scripts/test-db-preflight.mjs'],
    reporters: [...configDefaults.reporters, './scripts/slow-tests.mjs'],
    includeTaskLocation: true,
    projects: [
      { extends: true, test: { name: 'packages', include: ['packages/*/src/**/*.test.ts'] } },
      'apps/web/vitest.config.ts',
    ],
  },
});
